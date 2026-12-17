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
  const origin = "https://utantill.example";
  const app = createApp(db, {
    origin,
    issuer: "https://hub.example",
    cookieSecret: randomUUID(),
    async begin() {
      return {
        authorization: new URL("https://hub.example/login"),
        transaction: { verifier: "verifier", state: "state", nonce: "nonce" },
      };
    },
    async finish(search, transaction) {
      assert.equal(transaction.state, "state");
      const subject = new URLSearchParams(search).get("code")!;
      return { subject, canEdit: subject === "alice" };
    },
  });
  async function signIn(code: string) {
    const start = await app.request("/api/auth/login");
    const login = start.headers.get("set-cookie")!.split(";")[0];
    const callback = await app.request("/api/auth/callback?code=" + code, {
      headers: { cookie: login },
    });
    assert.equal(callback.headers.get("location"), "/");
    const cookie = callback.headers
      .getSetCookie()
      .find((c) => c.startsWith("__Host-utantill-session="))!
      .split(";")[0];
    const headers = { cookie, origin };
    const { user } = await (await app.request("/api/auth/session", { headers })).json();
    return { headers, path: "/api/practice/" + user.singer };
  }
  const { headers, path } = await signIn("alice");
  const bob = await signIn("bob");
  assert.notEqual(bob.path, path);
  assert.equal((await signIn("alice")).path, path);
  assert.equal(
    (await app.request("/api/auth/callback?code=alice")).headers.get("location"),
    "/?login=failed",
  );
  const songs = await app.request("/api/songs");
  assert.equal(songs.status, 200);
  assert.equal((await songs.json()).length, 1);
  assert.equal((await app.request("/api/missing", { headers })).status, 404);
  assert.equal(
    (await app.request("/api/songs/import", { method: "POST", headers: { origin } })).status,
    401,
  );
  assert.equal(
    (await app.request("/api/songs/import", { method: "POST", headers: bob.headers })).status,
    403,
  );
  const form = new FormData();
  form.append("file", new File([await readFile("apps/web/public/example-choir.zip")], "score.zip"));
  form.append("mode", "preview");
  const preview = await app.request("/api/songs/import", {method:"POST",body:form,headers});
  const draft = await preview.json();
  draft.tracks[0][0].word = "Draft";
  draft.keyChanges = [{bar:1,key:{fifths:-1,mode:"major"}}];
  form.set("mode", "save");
  form.set("draft", JSON.stringify(draft));
  const imported = await app.request("/api/songs/import", {
    method: "POST",
    body: form,
    headers,
  });
  assert.equal(imported.status, 200);
  const song = await imported.json();
  const { id } = song;
  assert.equal(song.tracks[0][0].word, "Draft");
  assert.deepEqual(song.keyChanges, draft.keyChanges);
  song.keyChanges[0].key = {fifths:2,mode:"minor"};
  song.tracks[0][0].word = "Revision";
  song.voices = ["S1","A","T","B","S2"];
  song.tracks.push(song.tracks[0]);
  song.tempos = [{start:0,end:3,bpm:70}];
  const update = () => app.request("/api/songs/"+id,{
    method:"PUT", headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(song),
  });
  assert.equal((await update()).status,200);
  assert.equal((await update()).status,409);
  const loaded = await (await app.request("/api/songs/"+id)).json();
  assert.equal(loaded.tracks[4][0].word,"Revision");
  assert.deepEqual(loaded.tempos, song.tempos);
  assert.deepEqual(loaded.keyChanges,song.keyChanges);
  song.revision = loaded.revision;
  song.keyChanges[0].bar = song.boundaries.length - 1;
  assert.equal((await update()).status,400);
  song.keyChanges = [];
  const length = song.tracks[0][0].duration;
  song.tracks[0][0].duration = 20;
  assert.equal((await update()).status,400);
  song.tracks[0][0].duration = length;
  // Omitted line data stays. Null removes it.
  const { tempos } = song;
  delete song.tempos;
  const kept = await update();
  assert.equal(kept.status, 200);
  assert.deepEqual((await kept.json()).tempos, tempos);
  song.revision++;
  song.tempos = null;
  const cleared = await update();
  assert.equal(cleared.status, 200);
  assert.ok(!("tempos" in (await cleared.json())));
  assert.deepEqual(loaded.writtenBars, song.writtenBars);
  assert.ok(song.writtenBars.length === song.boundaries.length - 1 && song.barLabels.length > 0);
  await sql`UPDATE songs SET score = score - 'writtenBars' - 'barLabels' WHERE id = ${id}`;
  assert.equal((await app.request("/api/songs/" + id + "/archive", { headers })).status, 200);
  assert.equal((await app.request("/api/songs/" + id + "/archive", { headers: bob.headers })).status, 200);
  assert.equal((await app.request("/api/songs/" + id, { method: "PUT", headers: bob.headers })).status, 403);
  await sql`DELETE FROM songs WHERE id = 'ode-to-joy'`;
  await initialize(db);
  const remaining = await (await app.request("/api/songs")).json();
  assert.deepEqual(
    remaining.map((s: { id: string }) => s.id),
    [id],
  );
  assert.ok(!("tracks" in remaining[0]) && !("backing" in remaining[0]) && !("writtenBars" in remaining[0]));
  const restored = await (await app.request("/api/songs/" + id)).json();
  assert.deepEqual([restored.writtenBars, restored.barLabels], [song.writtenBars, song.barLabels]);
  assert.equal((await app.request("/api/songs/" + id)).status, 200);
  assert.equal((await app.request("/api/songs/" + id + "/archive")).status, 401);
  assert.equal(
    (await app.request("/api/songs/" + id, { method: "PUT", headers: { origin } })).status,
    401,
  );
  assert.equal(
    (
      await app.request("/api/songs/import", {
        method: "POST",
        headers: { ...headers, origin: "https://other.example" },
      })
    ).status,
    403,
  );
  for (const target of [path, path + "/scoring"]) {
    assert.equal((await app.request(target)).status, 401);
    assert.equal((await app.request(target, { headers: bob.headers })).status, 403);
    assert.equal(
      (await app.request(target, { headers: { cookie: headers.cookie + "bad" } })).status,
      401,
    );
  }
  assert.equal((await app.request(path, { method: "POST", headers: bob.headers })).status, 403);
  assert.equal((await app.request(path, { method: "POST", headers: { origin } })).status, 401);
  const clientId = randomUUID();
  const saveTake = (frames: number[][] = []) => app.request(path, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      part: "S2",
      seconds: 1,
      accuracy: null,
      take: { clientId, score: {...loaded,track:loaded.tracks[4],timing:{bpm:loaded.bpm,tempos:loaded.tempos}}, recorded: true, frames, segments: [{ at: 0, beat: 0, duration: 1, bpm: 88 }] },
    }),
  });
  assert.equal((await saveTake([[0.8, 5], [0.4, 1]])).status, 400);
  assert.equal((await saveTake([[1.5, 5]])).status, 400);
  const saved = await saveTake();
  assert.equal(saved.status, 201);
  assert.deepEqual(await (await saveTake()).json(), await saved.clone().json());
  assert.equal(
    (await (await app.request(path + "/scoring", { headers })).json()).recordings.length,
    1,
  );
  const take = await saved.json();
  const detail = "?id=" + take.id;
  assert.equal((await (await app.request(path + detail, { headers })).json()).length, 1);
  assert.deepEqual(
    await (await app.request(bob.path + detail, { headers: bob.headers })).json(),
    [],
  );
  assert.equal(
    (await (await app.request(bob.path + "/scoring", { headers: bob.headers })).json()).recordings
      .length,
    0,
  );
  const logout = await app.request("/api/auth/logout", { method: "POST", headers });
  assert.equal(logout.status, 303);
  assert.match(logout.headers.get("set-cookie")!, /Max-Age=0/i);
  console.log("PostgreSQL integration checks passed");
} finally {
  await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`;
  await sql.end();
}
