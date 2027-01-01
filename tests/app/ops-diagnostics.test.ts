import { expect, spyOn, test } from "bun:test";
import { CheckError, checkReuseMs, createCheckRunner } from "@chalmers-choir/maintenance/checks";
import { diagnosticResult } from "@chalmers-choir/maintenance/diagnostics";
import { runtimeSettings } from "../../apps/api/src/runtime";
import { createApp } from "../../apps/api/src/app";
import { createAuthenticatedApp } from "../../apps/api/src/auth/routes";
import { memorySessionStore } from "../../apps/api/test/session-store";
import { testLocalSignIn } from "../../apps/api/test/local-sign-in";
import type { SourceArchives } from "../../apps/api/src/blob";
import { diagnosticReader } from "../../apps/api/src/ops/diagnostics";
import { createOpsReceiver } from "../../apps/api/src/ops/receiver";

import { log } from "../../apps/api/src/log";

const resource = "https://staging-utantill.chalmerssangkor.se";
const issuer = "https://staging-portal.chalmerssangkor.se/api/auth";
const clientId = "fixture-ops-service";
const scope = "api:utantill.diagnostics.read";
const cleanupScope = "api:utantill.maintenance.storage-cleanup.run";
const runtime = runtimeSettings({
  NODE_ENV: "production",
  ENVIRONMENT: "staging",
  APP_ORIGIN: resource,
  APP_VERSION: "1.2.3",
});
const providerKeys = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
  true,
  ["sign", "verify"],
);
const jwk = {
  ...(await crypto.subtle.exportKey("jwk", providerKeys.publicKey)),
  kid: "fixture",
  alg: "RS256",
  use: "sig",
};
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function bearer(changes: Record<string, unknown> = {}) {
  const iat = Math.floor(Date.now() / 1000);
  const message =
    encode({ alg: "RS256", typ: "at+jwt", kid: "fixture" }) +
    "." +
    encode({
      iss: issuer,
      aud: resource,
      sub: clientId,
      client_id: clientId,
      scope,
      iat,
      exp: iat + 300,
      jti: crypto.randomUUID(),
      ...changes,
    });
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    providerKeys.privateKey,
    new TextEncoder().encode(message),
  );
  return "Bearer " + message + "." + Buffer.from(signature).toString("base64url");
}

async function provider(url: string) {
  if (url === issuer + "/.well-known/openid-configuration")
    return Response.json({ issuer, jwks_uri: issuer + "/keys" });
  if (url === issuer + "/keys") return Response.json({ keys: [jwk] });
  throw Error("Unexpected fixture URL");
}

const database = {
  cutoff: "2026-12-29T00:00:00Z",
  live: 2,
  nonLive: 3,
  awaitingEligibility: 1,
  eligible: 1,
  retryDeferred: 1,
};
const totals = {
  total: { count: 4, bytes: 10 },
  live: { count: 1, bytes: 1 },
  nonLive: { count: 1, bytes: 2 },
  unmatched: { count: 1, bytes: 3 },
  unmanaged: { count: 1, bytes: 4 },
};
type Snapshot = Awaited<ReturnType<SourceArchives["diagnostics"]>>;

function fixture({
  partial = false,
  unavailable = false,
  fetch = provider,
  storageMissing = false,
  cleanup = async () => ({ deleted: 3, failed: 1 }),
}: {
  partial?: boolean;
  unavailable?: boolean;
  fetch?: typeof provider;
  storageMissing?: boolean;
  cleanup?: SourceArchives["cleanup"];
} = {}) {
  let memberAuthCalls = 0;
  let scanCalls = 0;
  let countCalls = 0;
  let checkCalls = 0;
  let cleanupCalls = 0;
  const checks = createCheckRunner([
    {
      feature: "database",
      run: async () => {
        checkCalls++;
      },
      reuseMs: checkReuseMs,
    },
    { feature: "storage" },
    {
      feature: "hub-sign-in",
      run: async () => {
        throw new CheckError("private-provider-reason");
      },
    },
  ]);
  const ops = createOpsReceiver(
    runtime,
    {},
    checks,
    storageMissing
      ? undefined
      : {
          async cleanup() {
            cleanupCalls++;
            return cleanup();
          },
          async diagnostics({ scanInventory = false } = {}): Promise<Snapshot> {
            if (!scanInventory) {
              countCalls++;
              return { database, inventory: { status: "not-requested" } };
            }
            scanCalls++;
            return {
              database,
              inventory: unavailable
                ? { status: "unavailable" }
                : partial
                  ? { status: "partial", reason: "limit", ...totals }
                  : { status: "complete", ...totals },
            };
          },
        },
    fetch,
  );
  const db = new Proxy(
    {},
    {
      get: () => {
        memberAuthCalls++;
        throw Error("Unexpected database access");
      },
    },
  );
  const app = createApp(db as never, runtime.public, undefined, {} as never, ops);
  return {
    app,
    ops,
    calls: () => ({ memberAuthCalls, scanCalls, countCalls, checkCalls }),
    cleanupCalls: () => cleanupCalls,
  };
}

async function read(
  app: Pick<ReturnType<typeof createApp>, "request">,
  path: string,
  authorization?: string,
  options: RequestInit = {},
) {
  const headers = new Headers(options.headers);
  if (authorization) headers.set("Authorization", authorization);
  const response = await app.request(resource + "/api/ops/" + path, { ...options, headers });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return { status: response.status, body: await response.json() };
}

test("disabled Ops routes fail closed even for an authenticated member", async () => {
  const app = createApp({} as never, runtime.public, undefined, {} as never);
  expect(await read(app, "feature-health", undefined, { headers: { Cookie: "utantill_session=fixture" } })).toEqual({
    status: 503,
    body: { code: "diagnostics_disabled" },
  });
  const wrongApp = { ...runtime, appId: "csk-bookie" as const };
  expect(createOpsReceiver(wrongApp, {}, createCheckRunner([]))).toBeUndefined();
  const local = runtimeSettings({ NODE_ENV: "development" });
  expect(createOpsReceiver(local, { HUB_ISSUER: issuer }, createCheckRunner([]))).toBeUndefined();
});

test("verifies the machine bearer for every endpoint, not a browser cookie or delegated user", async () => {
  const { app, calls } = fixture();
  for (const path of [
    "feature-health",
    "diagnostics",
    "diagnostics/storage",
    "diagnostics/storage-inventory",
    "maintenance",
  ]) {
    expect(
      (await read(app, path, undefined, { headers: { Cookie: "__Host-utantill_session=admin-fixture" } })).status,
    ).toBe(401);
    expect((await read(app, path, "Bearer invalid")).status).toBe(401);
  }
  const invalid = [
    { sub: "wrong-client", client_id: clientId },
    { sub: clientId, client_id: undefined },
    { sub: clientId, client_id: clientId, azp: "different-client" },
    { aud: "https://utantill.chalmerssangkor.se" },
    { iss: "https://portal.chalmerssangkor.se/api/auth" },
    { sub: "user", act: { sub: clientId }, sid: "fixture-session" },
    { exp: 1 },
  ];
  for (const claims of invalid) expect((await read(app, "diagnostics/storage", await bearer(claims))).status).toBe(401);
  expect(await read(app, "diagnostics/storage", await bearer({ scope: "api:utantill.other.read" }))).toEqual({
    status: 403,
    body: { code: "insufficient_scope" },
  });
  expect(calls()).toEqual({ memberAuthCalls: 0, scanCalls: 0, countCalls: 0, checkCalls: 0 });

  const unavailable = fixture({
    fetch: async () => {
      throw Error("private-provider-reason");
    },
  });
  expect(await read(unavailable.app, "feature-health", await bearer())).toEqual({
    status: 503,
    body: { code: "hub_unavailable" },
  });
});

test("a real singer/editor session is never a machine credential", async () => {
  const { ops, calls } = fixture();
  const origin = "http://127.0.0.1:4174";
  const app = createAuthenticatedApp(testLocalSignIn(origin), memorySessionStore(), ops);
  const login = await app.request("/api/auth/dev/sign-in", {
    method: "POST",
    headers: { origin },
    body: new URLSearchParams({ singer: "alice" }),
  });
  expect(login.status).toBe(302);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  expect((await (await app.request("/api/auth/session", { headers: { cookie } })).json()).user.canEdit).toBe(true);
  expect(await read(app, "diagnostics/storage", undefined, { headers: { cookie } })).toEqual({
    status: 401,
    body: { code: "invalid_token" },
  });
  expect(calls().countCalls).toBe(0);
});

test("accepts verified scoped machine identities without Login or Service Client credentials", async () => {
  const { app, calls, ops } = fixture();
  expect(ops).toBeDefined();
  expect(() =>
    createOpsReceiver(runtime, { HUB_ISSUER: "https://portal.chalmerssangkor.se/api/auth" }, createCheckRunner([])),
  ).toThrow("Unexpected HUB_ISSUER");
  for (const id of [clientId, "second-authorized-machine"]) {
    const authorization = await bearer({ sub: id, client_id: id });
    expect((await read(app, "feature-health", authorization)).status).toBe(200);
    expect((await read(app, "diagnostics/storage", authorization)).status).toBe(200);
  }
  const denied = await bearer({
    sub: "second-authorized-machine",
    client_id: "second-authorized-machine",
    scope: "api:utantill.other.read",
  });
  expect((await read(app, "diagnostics/storage", denied)).status).toBe(403);
  expect(calls().memberAuthCalls).toBe(0);
});

test("optional outbound Service Client credentials remain independent of the Ops receiver", async () => {
  const env = {
    API_CLIENT_ID: "fixture-utantill-service",
    API_CLIENT_SECRET: "fixture-utantill-service-secret",
    OIDC_CLIENT_ID: "fixture-utantill-login",
    OIDC_CLIENT_SECRET: "fixture-utantill-login-secret",
    COOKIE_SECRET: "fixture-separate-cookie-secret",
  };
  const checks = createCheckRunner([]);
  const ops = createOpsReceiver(runtime, env, checks, undefined, provider);
  const app = createApp({} as never, runtime.public, undefined, {} as never, ops);
  expect((await read(app, "feature-health", await bearer())).status).toBe(200);
  expect(() => createOpsReceiver(runtime, { API_CLIENT_ID: env.API_CLIENT_ID }, checks)).toThrow("API_CLIENT_SECRET");
  expect(() => createOpsReceiver(runtime, { ...env, API_CLIENT_SECRET: env.OIDC_CLIENT_SECRET }, checks)).toThrow(
    "Service Client credentials must be separate",
  );
});

test("observes existing feature checks and returns only explicit read-only descriptors", async () => {
  const { app, calls } = fixture();
  const authorization = await bearer();
  const feature = await read(app, "feature-health", authorization);
  expect(feature.status).toBe(200);
  expect(feature.body).toMatchObject({
    runtime: runtime.public,
    checks: [
      { feature: "database", state: "ok", checkedAt: expect.any(String), reuseMs: checkReuseMs },
      { feature: "storage", state: "off", checkedAt: expect.any(String), reuseMs: 0 },
      { feature: "hub-sign-in", state: "failed", reason: "error", checkedAt: expect.any(String), reuseMs: 0 },
    ],
  });
  expect(JSON.stringify(feature.body)).not.toContain("private-provider-reason");
  const repeated = await read(app, "feature-health", authorization);
  expect(repeated.body.checks[0]).toEqual(feature.body.checks[0]);
  expect(calls().checkCalls).toBe(1);
  const catalogue = await read(app, "diagnostics", authorization);
  expect(catalogue.status).toBe(200);
  expect(catalogue.body.runtime).toEqual(runtime.public);
  expect(catalogue.body.diagnostics.map(({ id }: { id: string }) => id)).toEqual(["storage", "storage-inventory"]);
  for (const entry of catalogue.body.diagnostics)
    expect(entry).toMatchObject({
      effect: "read",
      environments: ["development", "staging", "production"],
      parameters: [],
    });
  expect(await read(app, "diagnostics/cleanup", authorization)).toEqual({ status: 404, body: { code: "not_found" } });
  expect(await read(app, "diagnostics/storage", authorization, { method: "POST" })).toEqual({
    status: 405,
    body: { code: "method_not_allowed" },
  });
  expect(calls()).toEqual({ memberAuthCalls: 0, scanCalls: 0, countCalls: 0, checkCalls: 1 });
});

test("storage counts are independent of inventory and repeated inventory requests share one scan", async () => {
  const { app, calls } = fixture();
  const authorization = await bearer();
  expect(await read(app, "diagnostics/storage", authorization)).toMatchObject({
    status: 200,
    body: {
      runtime: runtime.public,
      result: {
        state: "ok",
        checkedAt: expect.any(String),
        values: {
          cutoffMs: Date.parse(database.cutoff),
          liveCount: 2,
          nonLiveCount: 3,
          awaitingEligibilityCount: 1,
          eligibleCount: 1,
          retryDeferredCount: 1,
        },
      },
    },
  });
  expect(calls().scanCalls).toBe(0);
  const results = await Promise.all([
    read(app, "diagnostics/storage-inventory", authorization),
    read(app, "diagnostics/storage-inventory", authorization),
  ]);
  expect(calls().scanCalls).toBe(1);
  expect(results[0]).toEqual(results[1]);
  expect(results[0]).toMatchObject({
    status: 200,
    body: {
      result: {
        state: "ok",
        values: {
          inventoryComplete: true,
          totalCount: 4,
          totalBytes: 10,
          observedCount: 4,
          observedBytes: 10,
          observedLiveCount: 1,
          observedLiveBytes: 1,
          observedNonLiveCount: 1,
          observedNonLiveBytes: 2,
          observedUnmatchedCount: 1,
          observedUnmatchedBytes: 3,
          observedUnmanagedCount: 1,
          observedUnmanagedBytes: 4,
        },
      },
    },
  });
  const partial = fixture({ partial: true });
  expect(await read(partial.app, "diagnostics/storage-inventory", authorization)).toMatchObject({
    status: 200,
    body: {
      result: {
        state: "partial",
        values: { inventoryComplete: false, totalCount: null, totalBytes: null, observedCount: 4, observedBytes: 10 },
      },
    },
  });
  const unavailable = fixture({ unavailable: true });
  const reply = await read(unavailable.app, "diagnostics/storage-inventory", authorization);
  expect(reply).toMatchObject({
    status: 200,
    body: { result: { state: "unavailable", checkedAt: expect.any(String) } },
  });
  expect(reply.body.result.values).toBeUndefined();
});

test("a deadline does not allow a second scan while the old provider is still stuck", async () => {
  const work = Promise.withResolvers<ReturnType<typeof diagnosticResult>>();
  let calls = 0;
  const read = diagnosticReader(
    () => {
      calls++;
      return work.promise;
    },
    { ttlMs: 0, timeoutMs: 5 },
  );
  expect((await read()).state).toBe("unavailable");
  expect((await read()).state).toBe("unavailable");
  expect(calls).toBe(1);
  work.resolve(diagnosticResult({ totalCount: 1 }));
  await Bun.sleep(1);
  expect((await read()).state).toBe("ok");
  expect(calls).toBe(2);
});

const commandPath = "maintenance/storage-cleanup";
const commandRequest = () => ({
  requestId: crypto.randomUUID(),
  expectedVersion: runtime.public.version,
  actorId: "github:42",
});
const commandPost = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

test("maintenance discovery is read-only; execution requires the exact separate service scope", async () => {
  const { app, calls, cleanupCalls } = fixture();
  const readBearer = await bearer();
  const writeBearer = await bearer({ scope: cleanupScope });
  expect(await read(app, "maintenance", readBearer)).toMatchObject({
    status: 200,
    body: {
      runtime: runtime.public,
      commands: [
        {
          id: "storage-cleanup",
          group: "Storage",
          effect: "write",
          destructive: true,
          parameters: [],
          metricKeys: ["deleted", "failed"],
          environments: ["development", "staging", "production"],
        },
      ],
    },
  });
  expect(cleanupCalls()).toBe(0);
  expect((await read(app, "maintenance", writeBearer)).status).toBe(403);
  const request = commandRequest();
  expect((await read(app, commandPath, readBearer, commandPost(request))).status).toBe(403);
  expect((await read(app, commandPath, undefined, commandPost(request))).status).toBe(401);
  expect(
    (
      await read(
        app,
        commandPath,
        await bearer({ scope: cleanupScope, sub: "user", act: { sub: clientId }, sid: "user-session" }),
        commandPost(request),
      )
    ).status,
  ).toBe(401);
  expect(
    (
      await read(
        app,
        commandPath,
        await bearer({ scope: cleanupScope, aud: "https://utantill.chalmerssangkor.se" }),
        commandPost(request),
      )
    ).status,
  ).toBe(401);
  expect((await read(app, "maintenance/unknown", writeBearer, commandPost(request))).status).toBe(405);
  expect(cleanupCalls()).toBe(0);
  expect(calls()).toEqual({ memberAuthCalls: 0, scanCalls: 0, countCalls: 0, checkCalls: 0 });

  const audit = spyOn(log, "audit");
  try {
    const result = await read(app, commandPath, writeBearer, commandPost(request));
    expect(result).toEqual({
      status: 200,
      body: {
        runtime: runtime.public,
        commandId: "storage-cleanup",
        requestId: request.requestId,
        startedAt: expect.any(String),
        reportedAt: expect.any(String),
        outcome: "partial",
        values: { deleted: 3, failed: 1 },
      },
    });
    expect(await read(app, commandPath, writeBearer, commandPost(request))).toEqual(result);
    expect(cleanupCalls()).toBe(1);
    expect(await read(app, commandPath, writeBearer, commandPost({ ...request, actorId: "github:43" }))).toEqual({
      status: 409,
      body: { code: "request-conflict" },
    });
    expect(audit).toHaveBeenCalledTimes(2);
    expect(audit).toHaveBeenCalledWith(
      "ops.maintenance_started",
      expect.objectContaining({
        commandRequestId: request.requestId,
        verifiedServiceId: clientId,
        assertedActorId: request.actorId,
      }),
    );
    expect(audit).toHaveBeenCalledWith(
      "ops.maintenance_reported",
      expect.objectContaining({
        commandRequestId: request.requestId,
        verifiedServiceId: clientId,
        assertedActorId: request.actorId,
        outcome: "partial",
      }),
    );
  } finally {
    audit.mockRestore();
  }
});

test("storage cleanup authenticates before reading a stream and rejects malformed or oversized commands", async () => {
  const { app, cleanupCalls } = fixture();
  const writeBearer = await bearer({ scope: cleanupScope });
  let reads = 0;
  const unread = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        reads++;
        controller.enqueue(new Uint8Array(8));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  expect(
    (
      await read(app, commandPath, undefined, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: unread,
      })
    ).status,
  ).toBe(401);
  expect(reads).toBe(0);
  const request = commandRequest();
  for (const body of [
    { ...request, verifiedServiceId: "forged-service" },
    { ...request, actorId: "arbitrary-actor" },
    { ...request, requestId: "invalid" },
  ]) {
    expect(await read(app, commandPath, writeBearer, commandPost(body))).toEqual({
      status: 400,
      body: { code: "invalid-request" },
    });
  }
  expect(
    await read(app, commandPath, writeBearer, {
      method: "POST",
      body: "{",
      headers: { "Content-Type": "application/json" },
    }),
  ).toEqual({
    status: 400,
    body: { code: "invalid-request" },
  });
  const oversized = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(2049));
      controller.close();
    },
  });
  expect(
    await read(app, commandPath, writeBearer, {
      method: "POST",
      body: oversized,
      headers: { "Content-Type": "application/json" },
    }),
  ).toEqual({
    status: 400,
    body: { code: "invalid-request" },
  });
  expect(
    await read(app, commandPath, writeBearer, commandPost({ ...request, expectedVersion: "old-version" })),
  ).toEqual({
    status: 409,
    body: { code: "version-mismatch" },
  });
  expect(cleanupCalls()).toBe(0);
});

test("a missing storage service has no maintenance command; failures expose only safe observations", async () => {
  const readBearer = await bearer();
  const writeBearer = await bearer({ scope: cleanupScope });
  const disabled = fixture({ storageMissing: true });
  expect(await read(disabled.app, "maintenance", readBearer)).toMatchObject({ status: 200, body: { commands: [] } });
  expect(await read(disabled.app, commandPath, writeBearer, commandPost(commandRequest()))).toEqual({
    status: 404,
    body: { code: "not-found" },
  });
  const failed = fixture({ cleanup: async () => ({ deleted: 0, failed: 1 }) });
  expect(await read(failed.app, commandPath, writeBearer, commandPost(commandRequest()))).toMatchObject({
    status: 200,
    body: { outcome: "failed", values: { deleted: 0, failed: 1 } },
  });
  const unknown = fixture({
    cleanup: async () => {
      throw Error("private-storage-provider-error");
    },
  });
  const result = await read(unknown.app, commandPath, writeBearer, commandPost(commandRequest()));
  expect(result).toMatchObject({ status: 200, body: { outcome: "unknown" } });
  expect(result.body.values).toBeUndefined();
  expect(JSON.stringify(result.body)).not.toContain("private-storage-provider-error");
});

test("the published OpenAPI describes the maintenance catalog and explicitly scoped execution body", async () => {
  const { app } = fixture();
  const response = await app.request(resource + "/api/openapi.json");
  expect(response.status).toBe(200);
  const document = await response.json();
  expect(document.paths["/api/ops/maintenance"].get.security).toEqual([{ opsBearer: [] }]);
  const operation = document.paths["/api/ops/maintenance/storage-cleanup"].post;
  expect(operation.security).toEqual([{ opsStorageCleanupBearer: [] }]);
  expect(operation.requestBody.content["application/json"].schema.required).toEqual([
    "requestId",
    "expectedVersion",
    "actorId",
  ]);
});
