import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createApp } from "../src/app";
import { initialize } from "../src/db/initialize";
import { localUrl } from "../src/db/local";

const schema = "test_" + randomUUID().replaceAll("-", "");
const sql = postgres(localUrl, { max: 1, onnotice: () => {} });
try {
  await sql`CREATE SCHEMA ${sql(schema)}`;
  await sql`SET search_path TO ${sql(schema)}`;
  const db = drizzle(sql);
  await initialize(db);
  await initialize(db);
  const app = createApp(db, "test-token");
  const songs = await app.request("/api/songs");
  assert.equal(songs.status, 200);
  assert.equal((await songs.json()).length, 1);
  assert.equal((await app.request("/api/missing")).status, 404);
  assert.equal((await app.request("/api/songs/import", { method: "POST" })).status, 401);
  const form = new FormData();
  form.append("file", new File([await readFile("apps/web/public/example-choir.zip")], "score.zip"));
  form.append("mode", "save");
  const imported = await app.request("/api/songs/import", {
    method: "POST",
    body: form,
    headers: { Authorization: "Bearer test-token" },
  });
  assert.equal(imported.status, 200);
  const { id } = await imported.json();
  assert.equal((await app.request("/api/songs/" + id + "/archive")).status, 200);
  await sql`DELETE FROM songs WHERE id = 'ode-to-joy'`;
  await initialize(db);
  const remaining = await (await app.request("/api/songs")).json();
  assert.deepEqual(remaining.map((s: { id: string }) => s.id), [id]);
  assert.ok(!("tracks" in remaining[0]) && !("backing" in remaining[0]));
  const path = "/api/practice/" + randomUUID();
  const saved = await app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      part: "Soprano",
      seconds: 1,
      accuracy: null,
      take: { recorded: true, frames: [], segments: [{ at: 0, beat: 0, duration: 1, bpm: 88 }] },
    }),
  });
  assert.equal(saved.status, 201);
  assert.equal((await (await app.request(path + "/scoring")).json()).recordings.length, 1);
  console.log("PostgreSQL integration checks passed");
} finally {
  await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`;
  await sql.end();
}
