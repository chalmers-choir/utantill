import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { sha256, sourceKey } from "../src/blob";
import { s3Store } from "../src/blob/s3";

// The S3 store against a disposable Garage, the server production uses.
const image = "dxflrs/garage:v2.6.0";
const container = "utantill-test-garage-" + randomBytes(4).toString("hex");

const run = promisify(execFile);
async function docker(...args: string[]) {
  try {
    return (await run("docker", args)).stdout.trim();
  } catch (error) {
    throw new Error(`docker ${args[0]} failed; check Docker is running. ${(error as { stderr?: string }).stderr ?? ""}`);
  }
}

const dir = await mkdtemp(join(tmpdir(), "utantill-garage-"));
try {
  const config = join(dir, "garage.toml");
  await writeFile(
    config,
    [
      'metadata_dir = "/var/lib/garage/meta"',
      'data_dir = "/var/lib/garage/data"',
      'db_engine = "lmdb"',
      "replication_factor = 1",
      'rpc_bind_addr = "[::]:3901"',
      'rpc_public_addr = "127.0.0.1:3901"',
      `rpc_secret = "${randomBytes(32).toString("hex")}"`,
      "[s3_api]",
      's3_region = "garage"',
      'api_bind_addr = "[::]:3900"',
      "",
    ].join("\n"),
  );
  await docker(
    "run", "--detach", "--name", container, "--publish", "127.0.0.1::3900",
    "--mount", `type=bind,source=${config},destination=/etc/garage.toml,readonly`,
    "--mount", "type=tmpfs,destination=/var/lib/garage",
    image,
  );
  const garage = (...args: string[]) => docker("exec", container, "/garage", ...args);
  let node = "";
  for (let attempt = 0; attempt < 40 && !node; attempt++) {
    try {
      node = (await garage("node", "id", "-q")).split("@")[0]!;
    } catch {
      await sleep(250);
    }
  }
  assert.ok(node, "Garage did not become ready");
  await garage("layout", "assign", "-z", "dc1", "-c", "1G", node);
  await garage("layout", "apply", "--version", "1");
  // Like production: a key that can read and write the bucket, but not own it.
  const accessKeyId = "GK" + randomBytes(12).toString("hex");
  const secretAccessKey = randomBytes(32).toString("hex");
  await garage("bucket", "create", "utantill");
  await garage("key", "import", "--yes", "-n", "utantill", accessKeyId, secretAccessKey);
  await garage("bucket", "allow", "--read", "--write", "utantill", "--key", accessKeyId);
  const port = (await docker("port", container, "3900/tcp")).split(":").at(-1);

  const blobs = s3Store({
    endpoint: `http://127.0.0.1:${port}`,
    region: "garage",
    bucket: "utantill",
    accessKeyId,
    secretAccessKey,
  });
  const bytes = new Uint8Array(randomBytes(300_000));
  const key = sourceKey(sha256(bytes));

  assert.equal(await blobs.get(key), null, "a missing source reads as null");
  await blobs.put(key, bytes, "application/zip");
  assert.deepEqual(await blobs.get(key), bytes);
  await blobs.put(key, bytes, "application/zip"); // content addressed: storing again is harmless
  assert.deepEqual(await blobs.get(key), bytes);
  await blobs.delete(key);
  assert.equal(await blobs.get(key), null);
  await blobs.delete(key); // deleting a missing source is not an error

  const wrongKey = s3Store({ endpoint: `http://127.0.0.1:${port}`, region: "garage", bucket: "utantill", accessKeyId, secretAccessKey: "0".repeat(64) });
  await assert.rejects(wrongKey.get(key), "a wrong secret fails loudly rather than reading as missing");
  console.log("S3 store passed against Garage");
} finally {
  await docker("rm", "--force", container).catch(() => {});
  await rm(dir, { recursive: true, force: true });
}
