import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { demo } from "@utantill/core/music";
import { fromLegacy, unroll, type Score } from "@utantill/core/score";
import { createApp } from "../src/app";
import { sha256, sourceKey } from "../src/blob";
import { filesystemStore } from "../src/blob/filesystem";
import { storageUsage } from "../src/blob/usage";
import { setUp } from "../src/db/setup";
import { createTestDatabase } from "./database";
import type { LogoutEvent } from "@chalmers-choir/auth";
import { consumeLogin } from "../src/auth/sessions";
import { checkHubAuth } from "./auth";

const database = await createTestDatabase();
const sql = postgres(database.url, { max: 2, onnotice: () => {} });
const blobDir = await mkdtemp(join(tmpdir(), "utantill-blobs-"));
const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));
try {
  const db = drizzle({ client: sql });
  await setUp(db, migrations);
  await setUp(db, migrations);
  const blobs = filesystemStore(blobDir);
  const origin = "https://utantill.example";
  const state = "s".repeat(43);
  const logoutEvents = new Map<string, LogoutEvent>();
  const app = createApp(
    db,
    {
      origin,
      issuer: "https://hub.example",
      cookieSecret: randomUUID(),
      async begin() {
        return {
          authorization: new URL("https://hub.example/login"),
          transaction: { verifier: "v".repeat(43), state, nonce: "n".repeat(43), startedAt: Date.now() },
        };
      },
      async finish(search, transaction) {
        assert.equal(transaction.state, state);
        const subject = new URLSearchParams(search).get("code")!;
        return {
          identity: { issuer: "https://hub.example", subject, sid: subject + "-session" },
          canEdit: subject === "alice",
          name: subject === "alice" ? "Alice A" : "Bob B",
        };
      },
      async logoutVerifier() {
        return async (token) => {
          const event = logoutEvents.get(token);
          if (!event) throw new Error("Invalid back-channel logout claims");
          return event;
        };
      },
    },
    blobs,
  );
  async function signIn(code: string) {
    const start = await app.request("/api/auth/login");
    const login = start.headers.get("set-cookie")!.split(";")[0];
    const callback = await app.request("/api/auth/callback?code=" + code + "&state=" + state, {
      headers: { cookie: login },
    });
    assert.equal(callback.headers.get("location"), "/");
    const cookie = callback.headers
      .getSetCookie()
      .find((c) => c.startsWith("__Host-utantill_session="))!
      .split(";")[0];
    const headers = { cookie, origin };
    const { user } = await (await app.request("/api/auth/session", { headers })).json();
    return { headers, user, path: "/api/practice/" + user.singer };
  }
  const alice = await signIn("alice");
  const bob = await signIn("bob");
  const guest = { headers: { origin } };
  assert.notEqual(bob.path, alice.path);
  assert.equal((await signIn("alice")).path, alice.path);
  assert.equal(alice.user.name, "Alice A");
  assert.equal((await app.request("/api/auth/callback?code=alice")).headers.get("location"), "/?login=failed");

  type Who = { headers: Record<string, string> };
  const call = (who: Who, method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { ...who.headers, ...(body !== undefined && { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const ids = async (who: Who) =>
    ((await (await call(who, "GET", "/api/songs")).json()) as { id: string }[]).map((s) => s.id);

  // Migrated and seeded once, visible to guests.
  const seeded = await (await app.request("/api/songs")).json();
  assert.equal(seeded.length, 1);
  assert.equal(seeded[0].id, "ode-to-joy");
  assert.equal(seeded[0].visibility, "public");
  assert.deepEqual(seeded[0].lines, ["Soprano", "Alto", "Tenor", "Bass"]);
  assert.equal((await app.request("/api/songs/ode-to-joy")).status, 200);
  process.env.ENVIRONMENT = "staging";
  const health = await app.request("/api/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok", version: "dev", environment: "staging" });
  assert.equal((await call(alice, "GET", "/api/missing")).status, 404);

  // Songs: create, update with revision checks, visibility.
  const score: Score = { ...fromLegacy(demo), title: "2. Second" };
  assert.equal((await call(guest, "POST", "/api/songs", { score })).status, 401);
  assert.equal((await call(bob, "POST", "/api/songs", { score })).status, 403);
  assert.equal((await call(alice, "POST", "/api/songs", { score: { ...score, measures: [] } })).status, 400);
  const created = await call(alice, "POST", "/api/songs", { score });
  assert.equal(created.status, 201);
  const song = await created.json();
  assert.equal(song.visibility, "members");
  assert.equal(song.revision, 1);
  const hidden = await (
    await call(alice, "POST", "/api/songs", { score: { ...score, title: "1. First" }, visibility: "editors" })
  ).json();
  assert.equal(hidden.visibility, "editors");

  assert.deepEqual(await ids(guest), ["ode-to-joy"]);
  assert.deepEqual(await ids(bob), [song.id, "ode-to-joy"]);
  assert.deepEqual(await ids(alice), [hidden.id, song.id, "ode-to-joy"]);
  assert.equal((await call(guest, "GET", "/api/songs/" + song.id)).status, 401);
  assert.equal((await call(bob, "GET", "/api/songs/" + song.id)).status, 200);
  assert.equal((await call(bob, "GET", "/api/songs/" + hidden.id)).status, 404);
  assert.equal((await call(alice, "GET", "/api/songs/" + hidden.id)).status, 200);

  const edited = { ...song.score, title: "2. Second, edited" };
  edited.parts[0].voices[0].notes[0].lyrics = { "1": { text: "Draft", syllabic: "single" } };
  const update = (who: Who, revision: number, body = edited) =>
    call(who, "PUT", "/api/songs/" + song.id, { revision, score: body });
  assert.equal((await update(bob, 1)).status, 403);
  const saved = await update(alice, 1);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).revision, 2);
  const stale = await update(alice, 1);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).revision, 2);
  const overfull = structuredClone(edited);
  overfull.parts[0].voices[0].notes[0].duration = 100 * 10080;
  assert.equal((await update(alice, 2, overfull)).status, 400);
  assert.equal((await call(alice, "PUT", "/api/songs/missing", { revision: 1, score: edited })).status, 404);
  const loaded = await (await call(bob, "GET", "/api/songs/" + song.id)).json();
  assert.equal(loaded.score.parts[0].voices[0].notes[0].lyrics["1"].text, "Draft");
  assert.equal(loaded.score.title, "2. Second, edited");
  assert.equal((await call(bob, "GET", "/api/songs")).status, 200);
  assert.equal((await (await call(bob, "GET", "/api/songs")).json())[0].title, "2. Second, edited");

  assert.equal((await call(bob, "PATCH", "/api/songs/" + song.id, { visibility: "public" })).status, 403);
  const patched = await call(alice, "PATCH", "/api/songs/" + song.id, { visibility: "public" });
  assert.equal((await patched.json()).visibility, "public");
  assert.deepEqual(await ids(guest), [song.id, "ode-to-joy"]);
  await call(alice, "PATCH", "/api/songs/" + song.id, { visibility: "members" });

  // Import: the importer may still be a stub. Source download is checked either way.
  const example = new Uint8Array(await readFile("apps/web/public/example-choir.zip"));
  const upload = (mode: string) => {
    const form = new FormData();
    form.append("file", new File([example], "example.zip"));
    form.append("mode", mode);
    return app.request("/api/songs/import", { method: "POST", body: form, headers: alice.headers });
  };
  assert.equal((await app.request("/api/songs/import", { method: "POST", headers: { origin } })).status, 401);
  assert.equal((await app.request("/api/songs/import", { method: "POST", headers: bob.headers })).status, 403);
  const preview = await upload("preview");
  let archived: string;
  if (preview.status === 200) {
    const result = await preview.json();
    assert.ok(result.score && Array.isArray(result.decisions));
    const first = await (await upload("save")).json();
    const second = await (await upload("save")).json();
    assert.ok(first.source && first.source === second.source && first.id !== second.id);
    assert.equal((await sql`SELECT count(*)::int AS n FROM sources`)[0].n, 1);
    archived = first.id;
  } else {
    assert.equal(preview.status, 400);
    console.log("Importer not available, import checks skipped:", (await preview.json()).message);
    const hash = sha256(example);
    await blobs.put(sourceKey(hash), example, "application/zip");
    await sql`INSERT INTO sources (hash, filename, bytes, content_type) VALUES (${hash}, 'example.zip', ${example.byteLength}, 'application/zip')`;
    await sql`UPDATE songs SET source_hash = ${hash} WHERE id = ${song.id}`;
    archived = song.id;
  }
  const source = await call(bob, "GET", `/api/songs/${archived}/source`);
  assert.equal(source.status, 200);
  assert.equal(source.headers.get("content-type"), "application/zip");
  assert.deepEqual(new Uint8Array(await source.arrayBuffer()), example);
  assert.equal((await call(guest, "GET", `/api/songs/${archived}/source`)).status, 401);
  assert.equal((await call(bob, "GET", "/api/songs/ode-to-joy/source")).status, 404);

  // Comments.
  const comments = "/api/songs/" + song.id + "/comments";
  const note = song.score.parts[1].voices[0];
  assert.equal((await call(guest, "GET", comments)).status, 401);
  assert.equal(
    (await call(bob, "POST", comments, { anchor: { kind: "measure", measure: "nope" }, body: "Hi" })).status,
    400,
  );
  assert.equal(
    (await call(bob, "POST", comments, { anchor: { kind: "note", voice: note.id, note: "nope" }, body: "Hi" })).status,
    400,
  );
  assert.equal((await call(bob, "POST", comments, { anchor: { kind: "song" }, body: "  " })).status, 400);
  assert.equal(
    (await call(bob, "POST", "/api/songs/" + hidden.id + "/comments", { anchor: { kind: "song" }, body: "Hi" })).status,
    404,
  );
  const mine = await (
    await call(bob, "POST", comments, {
      anchor: { kind: "note", voice: note.id, note: note.notes[0].id },
      body: "Breathe here",
    })
  ).json();
  assert.deepEqual(mine.author, { id: bob.user.singer, name: "Bob B" });
  assert.equal(mine.mine, true);
  const theirs = await (
    await call(alice, "POST", comments, { anchor: { kind: "measure", measure: "m2", voice: note.id }, body: "Softer" })
  ).json();
  const listed = await (await call(bob, "GET", comments)).json();
  assert.deepEqual(
    listed.map((c: { id: number; mine: boolean }) => [c.id, c.mine]),
    [
      [mine.id, true],
      [theirs.id, false],
    ],
  );
  assert.ok((await (await call(alice, "GET", comments)).json()).every((c: { mine: boolean }) => c.mine));
  const comment = (id: number) => "/api/comments/" + id;
  assert.equal((await call(alice, "PATCH", comment(mine.id), { body: "Changed" })).status, 403);
  assert.equal((await call(bob, "PATCH", comment(theirs.id), { resolved: true })).status, 403);
  assert.equal(
    (await (await call(bob, "PATCH", comment(mine.id), { body: "Breathe later" })).json()).body,
    "Breathe later",
  );
  assert.equal((await (await call(alice, "PATCH", comment(mine.id), { resolved: true })).json()).resolved, true);
  assert.equal((await call(bob, "DELETE", comment(theirs.id))).status, 403);
  assert.equal((await call(alice, "DELETE", comment(mine.id))).status, 204);
  assert.equal((await call(alice, "DELETE", comment(mine.id))).status, 404);
  // Anchors orphaned by an edit remain.
  const trimmed = structuredClone(loaded.score);
  trimmed.parts[1].voices[0].notes[0].id = "renamed";
  assert.equal((await update(alice, 2, trimmed)).status, 200);
  assert.equal((await (await call(bob, "GET", comments)).json()).length, 1);
  await call(alice, "PATCH", "/api/songs/" + song.id, { visibility: "editors" });
  assert.equal((await call(bob, "GET", comments)).status, 404);
  assert.equal((await call(bob, "PATCH", comment(theirs.id), { resolved: true })).status, 404);
  await call(alice, "PATCH", "/api/songs/" + song.id, { visibility: "members" });

  // Setlists.
  const setlist = {
    title: "Spring concert",
    date: "2027-04-01",
    songs: [{ songId: hidden.id }, { songId: song.id, note: "Encore" }],
  };
  assert.equal((await call(bob, "POST", "/api/setlists", setlist)).status, 403);
  assert.equal(
    (await call(alice, "POST", "/api/setlists", { ...setlist, songs: [{ songId: "missing" }] })).status,
    400,
  );
  const list = await (await call(alice, "POST", "/api/setlists", setlist)).json();
  assert.equal(list.songs.length, 2);
  assert.equal((await call(guest, "GET", "/api/setlists")).status, 401);
  const seen = await (await call(bob, "GET", "/api/setlists/" + list.id)).json();
  assert.deepEqual(seen.songs, [{ songId: song.id, title: "2. Second, edited", note: "Encore" }]);
  const reordered = await call(alice, "PUT", "/api/setlists/" + list.id, {
    ...setlist,
    notes: "Bring folders",
    songs: [{ songId: song.id }, { songId: "ode-to-joy" }],
  });
  assert.equal(reordered.status, 200);
  assert.deepEqual(
    (await reordered.json()).songs.map((s: { songId: string }) => s.songId),
    [song.id, "ode-to-joy"],
  );
  assert.equal((await (await call(bob, "GET", "/api/setlists")).json())[0].notes, "Bring folders");
  assert.equal((await call(alice, "PUT", "/api/setlists/missing", setlist)).status, 404);
  assert.equal((await call(alice, "DELETE", "/api/setlists/" + list.id)).status, 204);
  assert.equal((await call(bob, "GET", "/api/setlists/" + list.id)).status, 404);

  // Takes.
  for (const target of [alice.path, alice.path + "/scoring"]) {
    assert.equal((await app.request(target)).status, 401);
    assert.equal((await app.request(target, { headers: bob.headers })).status, 403);
    assert.equal((await app.request(target, { headers: { cookie: alice.headers.cookie + "bad" } })).status, 401);
  }
  assert.equal((await app.request(alice.path, { method: "POST", headers: bob.headers })).status, 403);
  assert.equal((await app.request(alice.path, { method: "POST", headers: { origin } })).status, 401);
  const current = await (await call(bob, "GET", "/api/songs/" + song.id)).json();
  const performance = unroll(current.score, current);
  const clientId = randomUUID();
  const saveTake = (who: { headers: Record<string, string>; path: string }, frames: number[][] = []) =>
    call(who, "POST", who.path, {
      part: performance.lines[1].name,
      seconds: 1,
      accuracy: null,
      take: {
        clientId,
        score: {
          id: current.id,
          revision: current.revision,
          title: current.score.title,
          voices: performance.voices,
          timing: { bpm: performance.bpm },
          track: performance.tracks[1],
          boundaries: performance.boundaries,
        },
        recorded: true,
        frames,
        segments: [{ at: 0, beat: 0, duration: 1, bpm: 88 }],
      },
    });
  assert.equal(
    (
      await saveTake(bob, [
        [0.8, 5],
        [0.4, 1],
      ])
    ).status,
    400,
  );
  assert.equal((await saveTake(bob, [[1.5, 5]])).status, 400);
  const frames = [
    [0.25, 5],
    [0.5, -3, 200],
  ];
  const first = await saveTake(bob, frames);
  assert.equal(first.status, 201);
  const take = await first.json();
  assert.deepEqual(await (await saveTake(bob, frames)).json(), take);
  assert.notEqual((await (await saveTake(alice)).json()).id, take.id);
  const history = await (await call(bob, "GET", bob.path + "?id=" + take.id)).json();
  assert.equal(history.length, 1);
  assert.deepEqual(history[0].take.frames, frames);
  assert.equal(history[0].part, "Alto");
  assert.equal((await (await call(bob, "GET", bob.path + "/scoring")).json()).recordings.length, 1);
  assert.deepEqual(await (await call(alice, "GET", alice.path + "?id=" + take.id)).json(), []);
  // A take of a song the singer can no longer see is hidden.
  await call(alice, "PATCH", "/api/songs/" + song.id, { visibility: "editors" });
  assert.deepEqual(await (await call(bob, "GET", bob.path)).json(), []);
  assert.equal((await (await call(bob, "GET", bob.path + "/scoring")).json()).recordings.length, 0);

  // Deleting a song removes its comments. Takes keep their snapshot.
  assert.equal((await call(bob, "DELETE", "/api/songs/" + song.id)).status, 403);
  assert.equal((await call(alice, "DELETE", "/api/songs/" + song.id)).status, 204);
  assert.equal((await sql`SELECT count(*)::int AS n FROM comments`)[0].n, 0);
  assert.equal((await (await call(bob, "GET", bob.path)).json()).length, 1);

  // The storage report finds archives and rows that have lost each other.
  const [stored] = await sql`SELECT hash FROM sources ORDER BY hash LIMIT 1`;
  const usage = await storageUsage(db, ["sources/stray.zip"]);
  assert.deepEqual(usage.untracked, ["sources/stray.zip"]);
  assert.ok(usage.missing.includes(sourceKey(stored.hash)));
  assert.equal(usage.missing.length, usage.sources.count);
  assert.equal(usage.takes.count, 2);
  assert.ok(usage.takes.bytes > 0);

  // The example is seeded into an empty library only.
  await sql`DELETE FROM songs WHERE id = 'ode-to-joy'`;
  await setUp(db, migrations);
  assert.ok(!(await ids(alice)).includes("ode-to-joy"));

  assert.equal(
    (await call({ headers: { ...alice.headers, origin: "https://other.example" } }, "POST", "/api/songs", { score }))
      .status,
    403,
  );
  const logout = await app.request("/api/auth/logout", { method: "POST", headers: alice.headers });
  assert.equal(logout.status, 303);
  assert.match(logout.headers.get("set-cookie")!, /Max-Age=0/i);
  assert.equal((await (await app.request("/api/auth/session", { headers: alice.headers })).json()).user, null);
  // One-time login-state digest and replay-safe issuer/subject/session scoping.
  const stateUses = await Promise.all([
    consumeLogin(db, "digest", Date.now() + 60_000),
    consumeLogin(db, "digest", Date.now() + 60_000),
  ]);
  assert.equal(stateUses.filter(Boolean).length, 1);
  const otherAlice = await signIn("alice");
  const callLogout = (token: string) =>
    app.request("/api/auth/backchannel-logout", {
      method: "POST",
      body: new URLSearchParams({ logout_token: token }),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
  assert.equal((await callLogout("invalid")).status, 400);
  const eventTime = Math.floor(Date.now() / 1000) * 1000;
  logoutEvents.set("logout-alice", {
    issuer: "https://hub.example",
    subject: "alice",
    sid: "alice-session",
    jti: "one",
    issuedAt: eventTime,
  });
  assert.equal((await callLogout("logout-alice")).status, 200);
  assert.equal((await (await app.request("/api/auth/session", { headers: otherAlice.headers })).json()).user, null);
  assert.equal(
    (await (await app.request("/api/auth/session", { headers: bob.headers })).json()).user.singer,
    bob.user.singer,
  );
  await Bun.sleep(eventTime + 1000 - Date.now() + 10);
  const freshAlice = await signIn("alice");
  assert.equal((await callLogout("logout-alice")).status, 200);
  assert.equal(
    (await (await app.request("/api/auth/session", { headers: freshAlice.headers })).json()).user.singer,
    freshAlice.user.singer,
  );
  const [storedSession] = await sql`SELECT digest FROM auth_sessions WHERE singer = ${freshAlice.user.singer}`;
  assert.match(storedSession.digest, /^[a-f0-9]{64}$/);
  assert.ok(!freshAlice.headers.cookie.includes(storedSession.digest));
  await checkHubAuth(db, blobs);
  console.log("PostgreSQL integration checks passed");
} finally {
  await sql.end();
  await database.drop();
  await rm(blobDir, { recursive: true, force: true });
}
