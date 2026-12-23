import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBlobStore } from "../../apps/api/src/blob";
import { filesystemStore } from "../../apps/api/src/blob/filesystem";

// A stand-in for the CSK storage service: path-style bucket/key, objects in memory.
async function fakeS3() {
  const objects = new Map<string, { body: Buffer; type: string }>();
  const server = createServer(async (request, response) => {
    const key = decodeURIComponent(new URL(request.url!, "http://s3").pathname);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    if (request.method === "PUT") {
      objects.set(key, { body: Buffer.concat(chunks), type: request.headers["content-type"] ?? "" });
      response.writeHead(200).end();
    } else if (request.method === "GET" && objects.has(key)) {
      const object = objects.get(key)!;
      response.writeHead(200, { "content-type": object.type }).end(object.body);
    } else if (request.method === "GET") {
      response.writeHead(404, { "content-type": "application/xml" }).end("<Error><Code>NoSuchKey</Code></Error>");
    } else if (request.method === "DELETE") {
      objects.delete(key);
      response.writeHead(204).end();
    } else {
      response.writeHead(405).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { endpoint, objects, close: () => server.close() };
}

const s3Env = (endpoint: string) => ({
  S3_ENDPOINT: endpoint,
  S3_REGION: "garage",
  S3_BUCKET: "utantill",
  S3_ACCESS_KEY_ID: "GKtest",
  S3_SECRET_ACCESS_KEY: "secret",
});

test("sources go to the S3 bucket when S3 is configured", async () => {
  const s3 = await fakeS3();
  try {
    const store = createBlobStore(s3Env(s3.endpoint));
    const bytes = new Uint8Array([1, 2, 3]);

    await store.put("sources/abc.zip", bytes, "application/zip");
    assert.deepEqual(s3.objects.get("/utantill/sources/abc.zip"), {
      body: Buffer.from(bytes),
      type: "application/zip",
    });
    assert.deepEqual(await store.get("sources/abc.zip"), bytes);
    assert.equal(await store.get("sources/missing.zip"), null);

    await store.delete("sources/abc.zip");
    assert.equal(s3.objects.size, 0);
  } finally {
    s3.close();
  }
});

// Half an S3 configuration would silently put sources on the container's disk instead.
test("partial S3 settings stop the API instead of falling back to disk", () => {
  const { S3_SECRET_ACCESS_KEY: _, ...partial } = s3Env("http://127.0.0.1:1");
  assert.throws(() => createBlobStore(partial), /S3_SECRET_ACCESS_KEY/);
});

test("source storage requires S3 even with no settings", () => {
  assert.throws(() => createBlobStore({}), /S3_ENDPOINT/);
  assert.throws(() => createBlobStore(s3Env("invalid")), /S3_ENDPOINT/);
});

// Integration tests run on the filesystem adapter, so it must behave like S3.
test("the filesystem and S3 adapters behave the same", async () => {
  const s3 = await fakeS3();
  const folder = await mkdtemp(join(tmpdir(), "utantill-blobs-"));
  try {
    for (const store of [createBlobStore(s3Env(s3.endpoint)), filesystemStore(folder)]) {
      const key = "sources/abc.zip";
      assert.equal(await store.get(key), null);
      await store.put(key, new Uint8Array([1]), "application/zip");
      await store.put(key, new Uint8Array([2, 3]), "application/zip");
      assert.deepEqual(await store.get(key), new Uint8Array([2, 3]));
      await store.delete(key);
      await store.delete(key);
      assert.equal(await store.get(key), null);
    }
  } finally {
    s3.close();
    await rm(folder, { recursive: true });
  }
});
