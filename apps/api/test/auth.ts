// Exercise the real shared OIDC client against a synthetic provider.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { cookieSessions, createAuthCookies, sessionDigest, sessionLifetimeMs } from "@chalmers-choir/auth";
import { eq } from "drizzle-orm";
import { authConfiguration, createHubSignIn } from "../src/auth/hub";
import { connect, type Database } from "../src/db/connection";
import { consumedLogins, authSessions } from "../src/db/schema";
import type { SourceArchives } from "../src/blob";
import { createApp } from "../src/app";
import { sessionStore } from "../src/auth/sessions";
import { runtimeSettings } from "../src/runtime";
import { testLocalSignIn } from "./local-sign-in";

const runtime = runtimeSettings({ NODE_ENV: "test" });

export async function checkHubAuth(db: Database, blobs: SourceArchives) {
  const issuer = "https://test-hub.example";
  const clientId = "utantill-test";
  const origin = "https://127.0.0.1:4174";
  const env = {
    NODE_ENV: "test",
    ENVIRONMENT: "test",
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: clientId,
    OIDC_CLIENT_SECRET: "test-client-secret",
    COOKIE_SECRET: randomUUID(),
    APP_ORIGIN: origin,
  };
  const config = authConfiguration(runtimeSettings(env), env);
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
          sid: "test-session",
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
    const app = createApp(db, runtime.public, createHubSignIn(config, sessionStore(db).consumeLogin), blobs);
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
      first.user.singer,
      createHash("sha256")
        .update(JSON.stringify([issuer, subject]))
        .digest("hex"),
    );
    const [stored] = await db.select().from(authSessions).where(eq(authSessions.subject, subject));
    assert.ok(stored);
    assert.equal(stored.issuer, issuer);
    assert.equal(stored.sid, "test-session");
    assert.deepEqual(stored.data, { singer: first.user.singer, canEdit: true, name: "Test Singer" });
    assert.equal(
      (await app.request(login.path, { headers: { cookie: login.cookie } })).headers.get("location"),
      "/?login=failed",
    );
    // A fresh provider code cannot consume the same signed login state again.
    const calls = usedCodes.size;
    const otherCode = login.path.replace(/code=\d+/, "code=" + ++issuedCode);
    const replay = await app.request(otherCode, { headers: { cookie: login.cookie } });
    assert.equal(replay.headers.get("location"), "/?login=failed");
    assert.equal(usedCodes.size, calls);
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

// Real database sessions are independent of a specific API instance or connection.
export async function checkDatabaseSessions(db: Database, url: string, blobs: SourceArchives) {
  const origin = "http://127.0.0.1:4174";
  const secret = randomUUID();
  const config = testLocalSignIn(origin, secret);
  const app = createApp(db, runtime.public, config, blobs);
  const secondDb = connect(url);
  try {
    const restarted = createApp(secondDb, runtime.public, config, blobs);
    const session = async (cookie: string, target = restarted) =>
      (await (await target.request("/api/auth/session", { headers: { cookie } })).json()).user;
    async function signIn(singer: string, cookie = "") {
      const response = await app.request("/api/auth/dev/sign-in", {
        method: "POST",
        headers: { origin, cookie },
        body: new URLSearchParams({ singer }),
      });
      assert.equal(response.status, 302);
      return response.headers.get("set-cookie")!.split(";")[0];
    }
    const alice = await signIn("alice");
    const payload = JSON.parse(Buffer.from(alice.split("=")[1]!.split(".")[0]!, "base64url").toString());
    assert.match(payload.data, /^[A-Za-z0-9_-]{43}$/);
    const digest = sessionDigest(payload.data);
    const [row] = await db.select().from(authSessions).where(eq(authSessions.tokenDigest, digest));
    assert.ok(row);
    assert.equal(row.issuer, null);
    assert.equal(row.subject, null);
    assert.equal(row.sid, null);
    assert.equal(row.issuedAt.getTime(), payload.issuedAt);
    assert.equal(row.expiresAt.getTime(), payload.issuedAt + sessionLifetimeMs);
    const singer = (await session(alice)).singer;
    assert.equal(
      singer,
      createHash("sha256")
        .update(JSON.stringify(["local", "alice"]))
        .digest("hex"),
    );
    assert.deepEqual(row.data, { singer, canEdit: true, name: "Local Alice" });
    assert.equal((await session(alice)).canEdit, true);
    assert.equal(await session(alice.slice(0, -1) + "!"), null);
    const old = await cookieSessions(
      createAuthCookies({ origin: new URL(origin), repository: "utantill", cookieSecret: secret }),
      (value): value is object => typeof value === "object" && value !== null,
    ).start({
      singer,
      canEdit: true,
      name: "Local Alice",
    });
    assert.equal(await session(old.cookie.split(";")[0]!), null);

    // Invalid logout origin leaves the cookie intact; a fresh sign-in revokes it.
    assert.equal(
      (
        await restarted.request("/api/auth/logout", {
          method: "POST",
          headers: { origin: "https://other.example", cookie: alice },
        })
      ).status,
      403,
    );
    assert.ok(await session(alice));
    const bob = await signIn("bob", alice);
    assert.notEqual(alice, bob);
    assert.equal(await session(alice), null);
    assert.equal((await session(bob)).canEdit, false);
    assert.equal(
      (await restarted.request("/api/auth/logout", { method: "POST", headers: { origin, cookie: bob } })).status,
      303,
    );
    assert.equal(await session(bob), null);
    assert.equal((await app.request("/api/setlists", { headers: { cookie: bob } })).status, 401);

    // Expiration in PostgreSQL is enforced even while the signed cookie is valid.
    const expired = await signIn("alice");
    const expiredToken = JSON.parse(Buffer.from(expired.split("=")[1]!.split(".")[0]!, "base64url").toString()).data;
    const expiredDigest = sessionDigest(expiredToken);
    await db
      .update(authSessions)
      .set({ issuedAt: new Date(Date.now() - sessionLifetimeMs - 1000), expiresAt: new Date(Date.now() - 1000) })
      .where(eq(authSessions.tokenDigest, expiredDigest));
    assert.equal(await session(expired), null);
    const live = await signIn("alice");
    const consumeLogin = sessionStore(db).consumeLogin;
    const consumed = "a".repeat(64);
    assert.deepEqual(
      (
        await Promise.all([consumeLogin(consumed, Date.now() + 60_000), consumeLogin(consumed, Date.now() + 60_000)])
      ).sort(),
      [false, true],
    );
    assert.equal(await consumeLogin("b".repeat(64), Date.now() - 1000), false);
    await db
      .update(consumedLogins)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(consumedLogins.digest, consumed));
    await sessionStore(db).cleanup();
    assert.equal((await db.select().from(authSessions).where(eq(authSessions.tokenDigest, expiredDigest))).length, 0);
    assert.equal((await db.select().from(consumedLogins).where(eq(consumedLogins.digest, consumed))).length, 0);
    assert.ok(await session(live));
  } finally {
    await secondDb.$client.end();
  }
}
