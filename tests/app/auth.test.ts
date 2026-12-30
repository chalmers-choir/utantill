import { runtimeSettings } from "../../apps/api/src/runtime";
import { testLocalSignIn } from "../../apps/api/test/local-sign-in";
import test from "node:test";
import assert from "node:assert/strict";
import { createAuthenticatedApp } from "../../apps/api/src/auth/routes";
import { cleanupAuthOnStartup } from "../../apps/api/src/auth/sessions";
import { log } from "../../apps/api/src/log";
import { memorySessionStore } from "../../apps/api/test/session-store";
const state = "s".repeat(43);

function authFor(env: NodeJS.ProcessEnv) {
  return authConfiguration(runtimeSettings(env), env);
}

import {
  authConfiguration,
  canEditLibrary,
  createHubSignIn,
  createLocalSignIn,
  displayName,
} from "../../apps/api/src/auth/hub";

const origin = "http://127.0.0.1:5173";
const path = "/api/auth/dev/sign-in";
function login(singer: string, source = origin) {
  return { method: "POST", headers: { origin: source }, body: new URLSearchParams({ singer }) };
}

test("missing Hub configuration keeps private APIs locked and dev login unavailable", async () => {
  const env = {
    NODE_ENV: "production",
    ENVIRONMENT: "staging",
    APP_ORIGIN: "https://staging-utantill.chalmerssangkor.se",
    APP_VERSION: "dev-fixture",
  };
  const auth = authFor(env);
  assert.equal(auth.config, undefined);
  assert.equal(auth.status, "✗ Hub sign-in disabled");
  assert.equal(authFor({ ...env, HUB_ISSUER: "https://staging-portal.chalmerssangkor.se/api/auth" }).config, undefined);
  assert.equal(
    createHubSignIn(auth, async () => true),
    undefined,
  );
  assert.throws(() => authFor({ NODE_ENV: "test", OIDC_CLIENT_SECRET: "private" }), /Missing OIDC_CLIENT_ID/);
  assert.throws(() => authFor({ NODE_ENV: "test", OIDC_CLIENT_ID: "partial" }), /Missing OIDC_CLIENT_SECRET/);
  assert.throws(() => testLocalSignIn("https://dev-utantill.chalmerssangkor.se"), /APP_ORIGIN/);
  const app = createAuthenticatedApp();
  assert.equal((await app.request(path, login("alice"))).status, 404);
  assert.equal((await app.request("/api/auth/login")).status, 503);
  assert.equal((await app.request("/api/songs/import", login("alice"))).status, 401);
  assert.equal((await app.request("/api/practice/me/scoring")).status, 401);
});

test("Utantill uses the matching deployed Hub binding and fixed session lifetime", () => {
  const env = {
    NODE_ENV: "production",
    APP_VERSION: "1.0.0",
    ENVIRONMENT: "production",
    APP_ORIGIN: "https://utantill.chalmerssangkor.se",
    OIDC_CLIENT_ID: "utantill",
    OIDC_CLIENT_SECRET: "fixture-client-secret",
    COOKIE_SECRET: "x".repeat(32),
  };
  const auth = authFor(env);
  assert.equal(auth.status, "✓ Hub sign-in");
  assert.equal(auth.config?.expectedIssuer, "https://portal.chalmerssangkor.se/api/auth");
  assert.equal(auth.sessionLifetimeMs, 12 * 60 * 60 * 1000);
  assert.equal(auth.cookies?.name("session"), "__Host-utantill_session");
  for (const tier of ["development", "staging"] as const) {
    const prefix = tier === "development" ? "dev" : tier;
    assert.equal(
      authFor({ ...env, ENVIRONMENT: tier, APP_ORIGIN: `https://${prefix}-utantill.chalmerssangkor.se` }).config
        ?.expectedIssuer,
      `https://${prefix}-portal.chalmerssangkor.se/api/auth`,
    );
  }
  assert.equal(
    authFor({ ...env, OIDC_ISSUER: "https://portal.chalmerssangkor.se/api/auth" }).config?.expectedIssuer,
    auth.config?.expectedIssuer,
  );
  assert.throws(
    () => authFor({ ...env, HUB_ISSUER: "https://staging-portal.chalmerssangkor.se/api/auth" }),
    /HUB_ISSUER/,
  );
  assert.throws(
    () => authFor({ ...env, OIDC_ISSUER: "https://staging-portal.chalmerssangkor.se/api/auth" }),
    /OIDC_ISSUER/,
  );
  assert.throws(() => authFor({ ...env, APP_ORIGIN: "https://bookie.chalmerssangkor.se" }), /APP_ORIGIN/);
});

test("local sign-in issues distinct sessions and rejects unknown singers and origins", async () => {
  const app = createAuthenticatedApp(testLocalSignIn("http://127.0.0.1:4174"), memorySessionStore());
  assert.equal((await app.request(path, login("other"))).status, 400);
  assert.equal((await app.request(path, login("alice", "https://other.example"))).status, 403);
  async function account(name: string) {
    const response = await app.request(path, login(name));
    const cookie = response.headers.get("set-cookie")!.split(";")[0];
    const session = await app.request("/api/auth/session", { headers: { cookie } });
    return (await session.json()).user.singer;
  }
  const alice = await account("alice");
  const response = await app.request(path, login("bob"));
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await (await app.request("/api/auth/session", { headers: { cookie } })).json()).user.name, "Local Bob");
  assert.equal(alice, await account("alice"));
  assert.notEqual(alice, await account("bob"));
});

test("Hub roles grant editing only for the exact Utantill admin role", () => {
  const claim = "https://chalmerssangkor.se/claims/utantill-roles";
  assert.equal(canEditLibrary({ [claim]: ["singer", "utantill-admin"] }), true);
  for (const roles of [undefined, null, true, "utantill-admin", [], ["admin"], ["utantill-admin-extra"]])
    assert.equal(canEditLibrary({ [claim]: roles, roles: ["utantill-admin"] }), false);
});

test("comment names come from profile claims", () => {
  assert.equal(displayName({ name: " Ada Lovelace ", preferred_username: "ada" }), "Ada Lovelace");
  assert.equal(displayName({ name: "", preferred_username: "ada" }), "ada");
  assert.equal(displayName({ name: 3 }), "Singer");
});

test("private responses cannot be cached and document policies match both hosts", async () => {
  const app = createAuthenticatedApp();
  const response = await app.request("/api/auth/session");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("permissions-policy"), "microphone=(self), camera=(), geolocation=()");
  assert.match(response.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
  assert.equal(response.headers.get("referrer-policy"), "same-origin");
});

test("sends the request ID along to Hub", async (t) => {
  const settings = authFor({
    NODE_ENV: "test",
    ENVIRONMENT: "test",
    HUB_ISSUER: "https://hub.example",
    OIDC_CLIENT_ID: "utantill",
    OIDC_CLIENT_SECRET: "hub-client-secret",
    COOKIE_SECRET: "x".repeat(32),
    APP_ORIGIN: "https://127.0.0.1:4174",
  })!;
  const sent: (string | null)[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get("x-request-id"));
    return Response.json({
      issuer: settings.config!.expectedIssuer,
      authorization_endpoint: "https://hub.example/authorize",
    });
  });
  const app = createAuthenticatedApp(
    createHubSignIn(settings, async () => true),
    memorySessionStore(),
  );
  const response = await app.request("/api/auth/login", { headers: { "x-request-id": "r1" } });
  assert.equal(response.status, 302);
  assert.deepEqual(sent, ["r1"]);
});

test("a failed Hub sign-in is logged with its reason", async (t) => {
  const failure = new Error("Hub sent an error");
  const app = createAuthenticatedApp(
    {
      issuer: "https://hub.example",
      origin: "https://127.0.0.1:4174",
      cookies: testLocalSignIn("https://127.0.0.1:4174").cookies,
      begin: async () => ({
        authorization: new URL("https://hub.example/login"),
        transaction: { verifier: "v".repeat(43), state, nonce: "n".repeat(43), startedAt: Date.now() },
      }),
      finish: async () => {
        throw failure;
      },
    },
    memorySessionStore(),
  );
  const warn = t.mock.method(log, "warn", () => {});
  const error = t.mock.method(log, "error", () => {});
  const start = await app.request("/api/auth/login");
  const cookie = start.headers.get("set-cookie")!.split(";")[0];
  const finish = (query: string, headers: Record<string, string> = { cookie }) =>
    app.request("/api/auth/callback?" + query, { headers });

  await finish("code=1&state=" + state, {});
  await finish("code=1&state=other");
  await finish("error=access_denied&state=" + state);
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments),
    [
      ["auth.sign_in_failed", { method: "hub", reason: "expired" }],
      ["auth.sign_in_failed", { method: "hub", reason: "state_mismatch" }],
      ["auth.sign_in_failed", { method: "hub", reason: "refused_by_hub" }],
    ],
  );
  assert.equal(error.mock.callCount(), 0);

  const response = await finish("code=1&state=" + state);
  assert.equal(response.headers.get("location"), "/?login=failed");
  assert.deepEqual(error.mock.calls[0].arguments, [
    "auth.sign_in_failed",
    { method: "hub", reason: "exchange_failed" },
  ]);
});

test("database session expires absolutely, rejects tampering and revokes on logout", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const app = createAuthenticatedApp(testLocalSignIn(origin), memorySessionStore());
  const response = await app.request(path, login("alice"));
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  assert.match(cookie, /^utantill_session=/);
  assert.match(response.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
  const user = async (cookie: string) =>
    (await (await app.request("/api/auth/session", { headers: { cookie } })).json()).user;
  assert.equal((await user(cookie)).canEdit, true);
  assert.equal((await user(cookie)).expires, now + 12 * 60 * 60 * 1000);
  assert.equal(await user(cookie.slice(0, -1) + "!"), null);
  assert.equal(await user("utantill-session=legacy"), null);
  const cleared = await app.request("/api/auth/logout", { method: "POST", headers: { origin, cookie } });
  assert.equal(cleared.status, 303);
  assert.ok(cleared.headers.getSetCookie().every((item) => item.includes("Max-Age=0")));
  assert.equal(await user(cookie), null);
  const next = await app.request(path, login("alice"));
  const freshCookie = next.headers.get("set-cookie")!.split(";")[0];
  now += 12 * 60 * 60 * 1000 - 1;
  assert.equal((await user(freshCookie)).canEdit, true);
  now += 1;
  assert.equal(await user(freshCookie), null);
});

test("auth startup cleanup logs failure without rejecting", async (t) => {
  const error = t.mock.method(log, "error", () => {});
  await cleanupAuthOnStartup({ cleanup: async () => ({ sessions: 1, logins: 1, logouts: 0 }) });
  assert.equal(error.mock.callCount(), 0);
  const failure = new Error("Unavailable");
  await cleanupAuthOnStartup({
    cleanup: async () => {
      throw failure;
    },
  });
  assert.deepEqual(error.mock.calls[0].arguments, ["auth.cleanup_failed", { err: failure }]);
});

test("hosted DEV never receives fake singer sign-in", () => {
  const env = {
    NODE_ENV: "production",
    ENVIRONMENT: "development",
    APP_ORIGIN: "https://dev-utantill.chalmerssangkor.se",
    APP_VERSION: "dev-fixture",
  };
  const runtime = runtimeSettings(env);
  assert.equal(authConfiguration(runtime, env).local, false);
  assert.throws(() => createLocalSignIn(runtime, "development"), /loopback/);
});
