import test from "node:test";
import assert from "node:assert/strict";
import { createAuthenticatedApp } from "../../apps/api/src/auth/routes";
import { canEditLibrary, createHubSignIn, displayName, hubStatus, readHubConfig } from "../../apps/api/src/auth/hub";

const origin = "http://127.0.0.1:5173";
const path = "/api/auth/dev/sign-in";
function login(singer: string, source = origin) {
  return { method: "POST", headers: { origin: source }, body: new URLSearchParams({ singer }) };
}

test("missing Hub configuration keeps private APIs locked and dev login unavailable", async () => {
  assert.equal(readHubConfig({}), undefined);
  const status = hubStatus({ UTANTILL_HUB_CLIENT_SECRET: "private" });
  assert.match(status, /missing UTANTILL_HUB_ISSUER, UTANTILL_HUB_CLIENT_ID, UTANTILL_ORIGIN/);
  assert.ok(!status.includes("private"));
  assert.equal(readHubConfig({ UTANTILL_HUB_CLIENT_ID: "partial" }), undefined);
  assert.throws(() => readHubConfig({ UTANTILL_HUB_ISSUER: "http://hub.example" }));
  const app = createAuthenticatedApp();
  assert.equal((await app.request(path, login("alice"))).status, 404);
  assert.equal((await app.request("/api/auth/login")).status, 503);
  assert.equal((await app.request("/api/songs/import", login("alice"))).status, 401);
  assert.equal((await app.request("/api/practice/me/scoring")).status, 401);
});

test("local sign-in issues distinct sessions and rejects unknown singers and origins", async () => {
  const app = createAuthenticatedApp({
    local: true,
    issuer: "local",
    origin: "http://127.0.0.1:4174",
    cookieSecret: crypto.randomUUID(),
  });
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
    UTANTILL_HUB_ISSUER: "https://hub.example",
    UTANTILL_HUB_CLIENT_ID: "utantill",
    UTANTILL_HUB_CLIENT_SECRET: "hub-client-secret",
    UTANTILL_ORIGIN: "https://utantill.example",
  })!;
  const sent: (string | null)[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get("x-request-id"));
    return Response.json({ issuer: settings.expectedIssuer, authorization_endpoint: "https://hub.example/authorize" });
  });
  const app = createAuthenticatedApp(createHubSignIn(settings));
  const response = await app.request("/api/auth/login", { headers: { "x-request-id": "r1" } });
  assert.equal(response.status, 302);
  assert.deepEqual(sent, ["r1"]);
});
