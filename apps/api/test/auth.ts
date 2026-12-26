// Exercise the real shared OIDC client and logout verifier with a synthetic provider and the disposable database.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createHubSignIn, readHubConfig } from "../src/auth/hub";
import type { Database } from "../src/db/connection";
import type { BlobStore } from "../src/blob";
import { createApp } from "../src/app";

export async function checkHubAuth(db: Database, blobs: BlobStore) {
  const issuer = "https://test-hub.example";
  const clientId = "utantill-test";
  const origin = "https://utantill.example";
  const config = readHubConfig({
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: clientId,
    OIDC_CLIENT_SECRET: "test-client-secret",
    COOKIE_SECRET: randomUUID(),
    APP_ORIGIN: origin,
  })!;
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test", alg: "ES256", use: "sig" };
  const subject = "jwt-member";
  const sid = "jwt-session";
  const encode = (payload: object) => Buffer.from(JSON.stringify(payload)).toString("base64url");
  function jwt(payload: object) {
    const input = encode({ alg: "ES256", kid: "test" }) + "." + encode(payload);
    return (
      input +
      "." +
      sign("sha256", Buffer.from(input), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")
    );
  }
  let nonce = "";
  let challenge = "";
  let roleStatus: "good" | "missing" | "wrong-subject" = "good";
  let badNonce = false;
  const original = globalThis.fetch;
  globalThis.fetch = (async (raw: string | URL, init?: RequestInit) => {
    const url = new URL(raw);
    assert.equal(url.origin, issuer);
    if (url.pathname.includes(".well-known"))
      return Response.json({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        jwks_uri: issuer + "/jwks",
        userinfo_endpoint: issuer + "/userinfo",
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["ES256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic"],
      });
    if (url.pathname === "/token") {
      assert.equal(init?.method, "POST");
      const verifier = new URLSearchParams(String(init?.body)).get("code_verifier");
      assert.ok(verifier);
      assert.equal(createHash("sha256").update(verifier).digest("base64url"), challenge);
      const iat = Math.floor(Date.now() / 1000);
      return Response.json({
        token_type: "Bearer",
        access_token: "access",
        expires_in: 300,
        id_token: jwt({
          iss: issuer,
          aud: clientId,
          iat,
          exp: iat + 300,
          sub: subject,
          sid,
          nonce: badNonce ? "wrong" : nonce,
        }),
      });
    }
    if (url.pathname === "/jwks") return Response.json({ keys: [jwk] });
    if (url.pathname === "/userinfo")
      return roleStatus === "missing"
        ? new Response(null, { status: 503 })
        : Response.json({
            sub: roleStatus === "wrong-subject" ? "other-member" : subject,
            name: "Test Singer",
            "https://chalmerssangkor.se/claims/utantill-roles": ["utantill-admin"],
          });
    throw new Error("Unexpected test endpoint");
  }) as typeof fetch;
  try {
    const app = createApp(db, createHubSignIn(config, db), blobs);
    async function begin() {
      const start = await app.request("/api/auth/login");
      const url = new URL(start.headers.get("location")!);
      nonce = url.searchParams.get("nonce")!;
      challenge = url.searchParams.get("code_challenge")!;
      const cookie = start.headers.get("set-cookie")!.split(";")[0];
      return { cookie, path: "/api/auth/callback?code=test&state=" + url.searchParams.get("state")! };
    }
    const session = async (cookie: string) =>
      (await (await app.request("/api/auth/session", { headers: { cookie } })).json()).user;
    async function finish(login: Awaited<ReturnType<typeof begin>>) {
      const result = await app.request(login.path, { headers: { cookie: login.cookie } });
      assert.equal(result.headers.get("location"), "/");
      const cookie = result.headers
        .getSetCookie()
        .find((item) => item.startsWith("__Host-utantill_session="))!
        .split(";")[0];
      return { cookie, user: await session(cookie) };
    }
    const login = await begin();
    const first = await finish(login);
    assert.equal(first.user.canEdit, true);
    assert.equal(first.user.name, "Test Singer");
    assert.equal(
      (await app.request(login.path, { headers: { cookie: login.cookie } })).headers.get("location"),
      "/?login=failed",
    );
    roleStatus = "missing";
    const fallback = await finish(await begin());
    assert.equal(fallback.user.singer, first.user.singer);
    assert.equal(fallback.user.canEdit, false);
    roleStatus = "wrong-subject";
    const mismatched = await finish(await begin());
    assert.equal(mismatched.user.singer, first.user.singer);
    assert.equal(mismatched.user.canEdit, false);
    badNonce = true;
    const failed = await begin();
    assert.equal(
      (await app.request(failed.path, { headers: { cookie: failed.cookie } })).headers.get("location"),
      "/?login=failed",
    );
    const logout = async (token: string) =>
      app.request("/api/auth/backchannel-logout", {
        method: "POST",
        body: new URLSearchParams({ logout_token: token }),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });
    const event = {
      iss: issuer,
      aud: clientId,
      iat: Math.floor(Date.now() / 1000),
      jti: randomUUID(),
      sub: subject,
      sid,
      events: { "http://schemas.openid.net/event/backchannel-logout": {} },
    };
    assert.equal((await logout(jwt({ ...event, aud: "not-this-client" }))).status, 400);
    assert.equal((await session(first.cookie)).canEdit, true);
    assert.equal((await logout(jwt(event))).status, 200);
    assert.equal(await session(first.cookie), null);
    assert.equal(await session(fallback.cookie), null);
    assert.equal(await session(mismatched.cookie), null);
  } finally {
    globalThis.fetch = original;
  }
}
