import test from "node:test";
import assert from "node:assert/strict";
import { createAuthenticatedApp } from "../../apps/api/src/auth/routes";
import { log } from "../../apps/api/src/log";
import type { SessionData, SessionStore, Session } from "../../apps/api/src/auth/sessions";
import type { Database } from "../../apps/api/src/db/connection";

function memoryStore(): SessionStore<SessionData> {
  const rows = new Map<string, Session<SessionData>>();
  return {
    async insert(digest, session) {
      rows.set(digest, session);
    },
    async find(digest) {
      return rows.get(digest);
    },
    async delete(digest) {
      rows.delete(digest);
    },
    async revokeFromHub() {
      throw new Error("Not used by these tests");
    },
  };
}
const state = "s".repeat(43);

import { canEditLibrary, createHubSignIn, displayName, hubStatus, readHubConfig } from "../../apps/api/src/auth/hub";

const origin = "http://127.0.0.1:5173";
const path = "/api/auth/dev/sign-in";
function login(singer: string, source = origin) {
  return { method: "POST", headers: { origin: source }, body: new URLSearchParams({ singer }) };
}

test("missing Hub configuration keeps private APIs locked and dev login unavailable", async () => {
  assert.equal(readHubConfig({}), undefined);
  const status = hubStatus({ OIDC_CLIENT_SECRET: "private" });
  assert.match(status, /missing OIDC_ISSUER, OIDC_CLIENT_ID, APP_ORIGIN/);
  assert.ok(!status.includes("private"));
  assert.equal(readHubConfig({ OIDC_CLIENT_ID: "partial" }), undefined);
  assert.throws(() => readHubConfig({ OIDC_ISSUER: "http://hub.example" }));
  const app = createAuthenticatedApp();
  assert.equal((await app.request(path, login("alice"))).status, 404);
  assert.equal((await app.request("/api/auth/login")).status, 503);
  assert.equal((await app.request("/api/songs/import", login("alice"))).status, 401);
  assert.equal((await app.request("/api/practice/me/scoring")).status, 401);
});

test("local sign-in issues distinct sessions and rejects unknown singers and origins", async () => {
  const app = createAuthenticatedApp(
    {
      local: true,
      issuer: "local",
      origin: "http://127.0.0.1:4174",
      cookieSecret: crypto.randomUUID(),
    },
    memoryStore(),
  );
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
  const settings = readHubConfig({
    OIDC_ISSUER: "https://hub.example",
    OIDC_CLIENT_ID: "utantill",
    OIDC_CLIENT_SECRET: "hub-client-secret",
    COOKIE_SECRET: "x".repeat(32),
    APP_ORIGIN: "https://utantill.example",
  })!;
  const sent: (string | null)[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get("x-request-id"));
    return Response.json({ issuer: settings.expectedIssuer, authorization_endpoint: "https://hub.example/authorize" });
  });
  const app = createAuthenticatedApp(createHubSignIn(settings, {} as Database), memoryStore());
  const response = await app.request("/api/auth/login", { headers: { "x-request-id": "r1" } });
  assert.equal(response.status, 302);
  assert.deepEqual(sent, ["r1"]);
});

test("a failed Hub sign-in is logged with its reason", async (t) => {
  const failure = new Error("Hub sent an error");
  const app = createAuthenticatedApp(
    {
      issuer: "https://hub.example",
      origin: "https://utantill.example",
      cookieSecret: crypto.randomUUID(),
      begin: async () => ({
        authorization: new URL("https://hub.example/login"),
        transaction: { verifier: "v".repeat(43), state, nonce: "n".repeat(43), startedAt: Date.now() },
      }),
      finish: async () => {
        throw failure;
      },
      logoutVerifier: async () => {
        throw Error("unused");
      },
    },
    memoryStore(),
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

test("logout revokes the browser's opaque session and ignores old signed-cookie sessions", async () => {
  const store = memoryStore();
  const app = createAuthenticatedApp(
    { local: true, issuer: "local", origin, cookieSecret: crypto.randomUUID() },
    store,
  );
  const response = await app.request(path, login("alice"));
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  assert.match(cookie, /^utantill_session=/);
  assert.match(response.headers.get("set-cookie")!, /HttpOnly; SameSite=Lax/);
  assert.equal((await (await app.request("/api/auth/session", { headers: { cookie } })).json()).user.canEdit, true);
  const revoked = await app.request("/api/auth/logout", { method: "POST", headers: { origin, cookie } });
  assert.equal(revoked.status, 303);
  assert.equal((await (await app.request("/api/auth/session", { headers: { cookie } })).json()).user, null);
  assert.equal(
    (await (await app.request("/api/auth/session", { headers: { cookie: "utantill-session=legacy" } })).json()).user,
    null,
  );
});
