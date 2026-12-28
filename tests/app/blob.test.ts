import test from "node:test";
import assert from "node:assert/strict";
import { sourceStorage } from "../../apps/api/src/blob";
import { localStorageSettings } from "../../apps/api/src/db/local";

test("source storage requires a complete configuration", () => {
  assert.throws(() => sourceStorage({}), /S3_ENDPOINT/);
  const { S3_SECRET_ACCESS_KEY: _, ...partial } = localStorageSettings;
  assert.throws(() => sourceStorage(partial), /S3_SECRET_ACCESS_KEY/);
});

test("local archives use a loopback Garage bucket, not a deployment bucket", () => {
  assert.ok(sourceStorage(localStorageSettings));
  assert.throws(() => sourceStorage({ ...localStorageSettings, S3_BUCKET: "utantill" }), /S3_BUCKET/);
});

test("deployed archives are bound to their environment and app bucket", () => {
  const env = {
    ...localStorageSettings,
    S3_BUCKET: "utantill",
    S3_ENDPOINT: "https://staging-s3.chalmerssangkor.se",
    ENVIRONMENT: "staging",
  };
  assert.ok(sourceStorage(env));
  assert.throws(() => sourceStorage({ ...env, ENVIRONMENT: "production" }), /S3_ENDPOINT/);
  assert.throws(() => sourceStorage({ ...env, S3_BUCKET: "klokkylen" }), /S3_BUCKET/);
});
