import test from "node:test";
import assert from "node:assert/strict";
import { createBlobStore } from "../apps/api/src/blob";

const s3 = {
  S3_ENDPOINT: "https://s3.example",
  S3_BUCKET: "utantill",
  S3_ACCESS_KEY_ID: "GK0123456789abcdef01234567",
  S3_SECRET_ACCESS_KEY: "secret",
};

test("sources go to S3 when it is configured, otherwise to the filesystem", () => {
  assert.doesNotThrow(() => createBlobStore({ ...s3 }));
  assert.doesNotThrow(() => createBlobStore({ UTANTILL_BLOB_DIR: "/tmp/utantill-blobs" }));
});

test("half an S3 configuration stops the API instead of falling back to the filesystem", () => {
  for (const missing of Object.keys(s3)) {
    const env: NodeJS.ProcessEnv = { ...s3, [missing]: "" };
    assert.throws(() => createBlobStore(env), /Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY together/);
  }
});
