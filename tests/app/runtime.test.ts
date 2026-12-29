import { expect, test } from "bun:test";
import { createApp } from "../../apps/api/src/app";
import { defaultPort, runtimeSettings } from "../../apps/api/src/runtime";

const hosted = {
  NODE_ENV: "production",
  ENVIRONMENT: "development",
  APP_ORIGIN: "https://dev-utantill.chalmerssangkor.se",
  APP_VERSION: "dev-abc123",
};

test("local development keeps the listening port and ignores the deployment origin", () => {
  const env = { ...hosted, NODE_ENV: "development", ENVIRONMENT: "staging" };
  const runtime = runtimeSettings(env, { local: true });
  expect(runtime.mode).toBe("local");
  expect(runtime.environment).toBe("development");
  expect(runtime.origin).toBe(`http://127.0.0.1:${defaultPort}`);
  expect(runtime.port ?? defaultPort).toBe(defaultPort);
  const other = runtimeSettings({ ...env, PORT: "4180" }, { local: true });
  expect(other.port).toBe(4180);
  expect(other.origin).toBe("http://127.0.0.1:4180");
  expect(() => runtimeSettings({ ...env, PORT: "0" }, { local: true })).toThrow("Invalid PORT");
});

test.each([
  ["development", "https://dev-utantill.chalmerssangkor.se", "dev-abc123"],
  ["staging", "https://staging-utantill.chalmerssangkor.se", "1.0.0"],
  ["production", "https://utantill.chalmerssangkor.se", "1.0.0"],
])("health retains its deployed response for %s", async (environment, origin, version) => {
  const runtime = runtimeSettings({
    NODE_ENV: "production",
    ENVIRONMENT: environment,
    APP_ORIGIN: origin,
    APP_VERSION: version,
  });
  expect(runtime.mode).toBe("deployed");
  expect(runtime.origin).toBe(origin);
  const db = { execute: async () => {} };
  const app = createApp(db as never, runtime.public, undefined, {} as never);
  const response = await app.request("/api/health");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ status: "ok", environment, version });
  db.execute = async () => {
    throw Error("Database unavailable");
  };
  const unavailable = await app.request("/api/health");
  expect(unavailable.status).toBe(503);
  expect(unavailable.headers.get("cache-control")).toBe("no-store");
  expect(await unavailable.json()).toEqual({ status: "unavailable", environment, version });
});

test("disposable runner metadata does not grant deployed or local privileges", () => {
  const runtime = runtimeSettings({ NODE_ENV: "test", APP_ORIGIN: "http://127.0.0.1:4174" });
  expect(runtime.mode).toBe("test");
  expect(runtime.public).toEqual({ appId: "utantill", environment: "test", version: "dev" });
  expect(() => runtimeSettings({ ...hosted, APP_ORIGIN: "http://127.0.0.1:4174" })).toThrow("APP_ORIGIN");
});

test.each([
  [{ ...hosted, APP_ORIGIN: "" }, "APP_ORIGIN"],
  [{ ...hosted, APP_ORIGIN: "https://staging-utantill.chalmerssangkor.se" }, "APP_ORIGIN"],
  [{ ...hosted, APP_VERSION: "" }, "APP_VERSION"],
  [{ ...hosted, ENVIRONMENT: "preview" }, "ENVIRONMENT"],
  [{ ...hosted, PORT: "65536" }, "PORT"],
])("invalid runtime settings fail before opening the database", (env, setting) => {
  const result = Bun.spawnSync({
    cmd: [process.execPath, "apps/api/src/server.ts"],
    env: { ...env, DATABASE_URL: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(result.exitCode).not.toBe(0);
  const logs = result.stdout.toString() + result.stderr.toString();
  expect(logs).toContain("app.crashed");
  expect(logs).toContain(setting);
  expect(logs).not.toContain("DATABASE_URL is required");
});

test("normal logging uses validated public metadata rather than bootstrap environment", () => {
  const result = Bun.spawnSync({
    cmd: [
      process.execPath,
      "-e",
      `
      import { configureLog, log } from "./apps/api/src/log";
      import { runtimeSettings } from "./apps/api/src/runtime";
      log.info("before");
      configureLog(runtimeSettings({ NODE_ENV: "test", APP_VERSION: "fixture" }).public);
      log.info("after");
    `,
    ],
    env: { ENVIRONMENT: "production", APP_VERSION: "bootstrap", LOG_LEVEL: "info" },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(result.exitCode).toBe(0);
  const [before, after] = result.stdout
    .toString()
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(before).toMatchObject({ service: "utantill", environment: "production", version: "bootstrap", msg: "before" });
  expect(after).toMatchObject({ service: "utantill", environment: "test", version: "fixture", msg: "after" });
});
