import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { localUrl } from "../src/db/local";

/**
 * Creates a disposable database, because the migrations name the public schema explicitly. It uses the server in
 * TEST_DATABASE_URL, or else starts the development PostgreSQL.
 */
export async function createTestDatabase() {
  if (!process.env.TEST_DATABASE_URL) {
    const up = Bun.spawn(["bun", "run", "db:up"], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      stdout: "inherit",
      stderr: "inherit",
    });
    if (await up.exited) throw new Error("Could not start the local database.");
  }
  const server = process.env.TEST_DATABASE_URL || localUrl;
  const name = "test_" + randomUUID().replaceAll("-", "");
  const admin = postgres(server, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(server);
  url.pathname = "/" + name;
  return {
    url: url.href,
    async drop() {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
