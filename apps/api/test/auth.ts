// Exercise the real shared OIDC client against a synthetic provider.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createHubSignIn, readHubConfig } from "../src/auth/hub";
import type { Database } from "../src/db/connection";
import type { SourceArchives } from "../src/blob";
import { createApp } from "../src/app";

export async function checkHubAuth(db: Database, blobs: SourceArchives) {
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
  let issuedCode = 0;
  const usedCodes = new Set<string>();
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
      const form = new URLSearchParams(String(init?.body));
      const code = form.get("code")!;
      if (usedCodes.has(code)) return Response.json({ error: "invalid_grant" }, { status: 400 });
      usedCodes.add(code);
      const verifier = form.get("code_verifier");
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
    const app = createApp(db, createHubSignIn(config), blobs);
    async function begin() {
      const start = await app.request("/api/auth/login");
      const url = new URL(start.headers.get("location")!);
      nonce = url.searchParams.get("nonce")!;
      challenge = url.searchParams.get("code_challenge")!;
      const cookie = start.headers.get("set-cookie")!.split(";")[0];
      return { cookie, path: "/api/auth/callback?code=" + ++issuedCode + "&state=" + url.searchParams.get("state")! };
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
  } finally {
    globalThis.fetch = original;
  }
}
