import { localStorageSettings as settings } from "../apps/api/src/db/local";

async function garage(...args: string[]) {
  const proc = Bun.spawn([
    "docker",
    "compose",
    "-f",
    "deploy/compose.dev.yaml",
    "exec",
    "-T",
    "storage",
    "/garage",
    ...args,
  ]);
  const output = await new Response(proc.stdout).text();
  if (await proc.exited) throw new Error("Garage command failed: " + args[0]);
  return output;
}

const { S3_BUCKET: bucket, S3_ACCESS_KEY_ID: key, S3_SECRET_ACCESS_KEY: secret } = settings;
if ((await garage("layout", "show")).includes("Current cluster layout version: 0")) {
  const node = (await garage("node", "id", "-q")).split("@")[0]!;
  await garage("layout", "assign", "-z", "local", "-c", "1G", node);
  await garage("layout", "apply", "--version", "1");
}
if (!(await garage("bucket", "list")).includes(bucket)) await garage("bucket", "create", bucket);
if (!(await garage("key", "list")).includes(key)) await garage("key", "import", "--yes", "-n", bucket, key, secret);
await garage("bucket", "allow", "--read", "--write", bucket, "--key", key);
