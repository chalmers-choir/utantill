import test from "node:test";
import assert from "node:assert/strict";
import { createAuthenticatedApp } from "../apps/api/src/auth/routes";
import { canEditLibrary, readHubConfig } from "../apps/api/src/auth/hub";

const origin = "http://127.0.0.1:5173";
const path = "/api/auth/dev/sign-in";
function login(singer: string, source = origin) {
  return { method: "POST", headers: { origin: source }, body: new URLSearchParams({ singer }) };
}

test("missing Hub configuration keeps private APIs locked and dev login unavailable", async () => {
  assert.equal(readHubConfig({}), undefined);
  assert.throws(() => readHubConfig({ UTANTILL_HUB_CLIENT_ID: "partial" }));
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
  assert.equal(alice, await account("alice"));
  assert.notEqual(alice, await account("bob"));
});

test("Hub roles grant editing only for the exact Utantill admin role", () => {
  const claim = "https://chalmerssangkor.se/claims/utantill-roles";
  assert.equal(canEditLibrary({ [claim]: ["singer", "utantill-admin"] }), true);
  for (const roles of [undefined, null, true, "utantill-admin", [], ["admin"], ["utantill-admin-extra"]])
    assert.equal(canEditLibrary({ [claim]: roles, roles: ["utantill-admin"] }), false);
});

test("temporary editor access requires the verified Hub email", () => {
  const email = "liam.cotton@hotmail.com";
  assert.equal(canEditLibrary({ email, email_verified: true }), true);
  assert.equal(canEditLibrary({ email: email.toUpperCase(), email_verified: true }), true);
  for (const email_verified of [undefined, false, "true"])
    assert.equal(canEditLibrary({ email, email_verified }), false);
  for (const other of [undefined, [email], "other@hotmail.com", email + ".example.org"])
    assert.equal(canEditLibrary({ email: other, email_verified: true }), false);
});
