import test from "node:test";
import assert from "node:assert/strict";
import { sourceStorage } from "../../apps/api/src/blob";
import { localStorageSettings } from "../../apps/api/src/db/local";
import { runtimeSettings } from "../../apps/api/src/runtime";

const local = runtimeSettings({ NODE_ENV: "development" }, { local: true });
const localEnv = { ...localStorageSettings, NODE_ENV: "development" };

test("source storage requires a complete configuration", () => {
  assert.throws(() => sourceStorage(local, {}), /S3_ENDPOINT/);
  const { S3_SECRET_ACCESS_KEY: _, ...partial } = localEnv;
  assert.throws(() => sourceStorage(local, partial), /S3_SECRET_ACCESS_KEY/);
});

test("local archives use a loopback Garage bucket, not a deployment bucket", () => {
  assert.ok(sourceStorage(local, localEnv));
  assert.throws(() => sourceStorage(local, { ...localEnv, S3_BUCKET: "utantill" }), /S3_BUCKET/);
  assert.throws(
    () => sourceStorage(local, { ...localEnv, S3_ENDPOINT: "https://s3.chalmerssangkor.se" }),
    /S3_ENDPOINT/,
  );
});

test("deployed archives are bound to their environment and app bucket", () => {
  for (const [environment, prefix] of [
    ["development", "dev-"],
    ["staging", "staging-"],
    ["production", ""],
  ]) {
    const runtime = runtimeSettings({
      NODE_ENV: "production",
      ENVIRONMENT: environment,
      APP_ORIGIN: `https://${prefix}utantill.chalmerssangkor.se`,
      APP_VERSION: "1.0.0",
    });
    const env = {
      ...localStorageSettings,
      NODE_ENV: "production",
      S3_BUCKET: "utantill",
      S3_ENDPOINT: `https://${prefix}s3.chalmerssangkor.se`,
    };
    assert.ok(sourceStorage(runtime, env));
    assert.throws(() => sourceStorage(runtime, { ...env, S3_ENDPOINT: "http://127.0.0.1:59000" }), /S3_ENDPOINT/);
    assert.throws(() => sourceStorage(runtime, { ...env, S3_BUCKET: "klokkylen" }), /S3_BUCKET/);
  }
});

test("isolated tests may use only local fixture storage", () => {
  const runtime = runtimeSettings({ NODE_ENV: "test", APP_ORIGIN: "http://127.0.0.1" });
  assert.ok(sourceStorage(runtime, { ...localEnv, NODE_ENV: "test", S3_BUCKET: "fixture-utantill" }));
  assert.throws(() => sourceStorage(runtime, { ...localEnv, NODE_ENV: "test", S3_BUCKET: "utantill" }), /S3_BUCKET/);
});
