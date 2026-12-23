#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { zipSync } from "fflate";
import type { SongRecord } from "@utantill/core/api";
import { buildPlan, ChangesetError, planSchema } from "@utantill/core/changeset";
import { dumpScore } from "@utantill/core/notation";
import { scoreSchema, type Score } from "@utantill/core/score";
import { planHtml, planText } from "./report";

const usage = `Read Utantill scores and plan corrections. Nothing is written to the app.

  utantill songs [--find TEXT]                   List songs with their ids
  utantill dump SONG [--bars 9-16] [--json]      Print a written score as text (--json for the stored score)
  utantill plan CHANGESET.yaml [--out PATH]      Check a changeset and write PLAN.json and PLAN.html
        [--score FILE]
  utantill show PLAN.json                        Print a plan's changes again
  utantill lint FILE                             Check a MusicXML file before import

SONG is a song id, a /library/ or /rehearse/ link, or a local file: MusicXML
(.musicxml, .xml, .mxl), a ZIP bundle, or a stored score or song record (.json).
Songs are read from the database in DATABASE_URL when it is set, otherwise from
the app at --env: prod (default), local (http://127.0.0.1:4174), dev
(http://127.0.0.1:5173) or a URL. UTANTILL_URL sets the default.
--bars takes printed labels (9-16, 12a) or written indices (#3-#5).
plan --score FILE checks a changeset against a local file instead.
Apply a plan in the editor: open the song, choose Open plan, review and Save changes.
See apps/cli/README.md for the changeset format.`;

const environments: Record<string, string> = {
  prod: "https://utantill.chalmerssangkor.se",
  local: "http://127.0.0.1:4174",
  dev: "http://127.0.0.1:5173",
};

function origin(env?: string) {
  const value = env ?? process.env.UTANTILL_URL ?? "prod";
  const url = environments[value] ?? value;
  if (!/^https?:\/\//.test(url))
    throw new ChangesetError(`Unknown environment “${value}”. Use prod, local, dev or a URL.`);
  return new URL(url).origin;
}

type Loaded = { id: string; revision: number; score: Score; source: string };

async function get<T>(source: string, path: string): Promise<T> {
  const res = await fetch(source + path, { headers: { accept: "application/json" } });
  const body = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok || !body)
    throw new ChangesetError(`${source}${path}: ${body?.message ?? res.status + " " + res.statusText}`);
  return body;
}

async function query<T>(run: (sql: BunSQL) => Promise<T>) {
  const sql = new Bun.SQL(process.env.DATABASE_URL!);
  try {
    return await run(sql);
  } finally {
    await sql.close();
  }
}

const importer = "../../api/src/features/library/import/index.ts";

// A local file: MusicXML or a ZIP goes through the importer; JSON is a stored
// score or a song record.
async function loadFile(path: string): Promise<Loaded> {
  const bytes = new Uint8Array(await readFile(path));
  const name = basename(path);
  if (/\.json$/i.test(path)) {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    const record = value?.score ? (value as SongRecord) : undefined;
    const score = scoreSchema.parse(record?.score ?? value);
    return { id: record?.id ?? name, revision: record?.revision ?? 0, score, source: "file:" + path };
  }
  // Typed here so the CLI does not type-check the API workspace.
  const { importBundle } = (await import(importer)) as { importBundle(zip: Uint8Array): Promise<{ score: Score }> };
  const zip = /\.zip$/i.test(path) ? bytes : zipSync({ [name]: bytes });
  try {
    const { score } = await importBundle(zip);
    return { id: name, revision: 0, score, source: "file:" + path };
  } catch (err) {
    throw new ChangesetError(`Cannot import ${name}: ${err instanceof Error ? err.message : err}`);
  }
}

async function loadSong(target: string, env?: string): Promise<Loaded> {
  if (existsSync(target)) return loadFile(resolve(target));
  const link = /^https?:\/\//.test(target) ? new URL(target) : undefined;
  const id = decodeURIComponent((link ? /\/(?:library|rehearse)\/([^/?#]+)/.exec(link.pathname)?.[1] : target) ?? "");
  if (!id) throw new ChangesetError(`Cannot find a song id in ${target}.`);
  if (process.env.DATABASE_URL && !link && !env) {
    const [row] = await query(
      (sql) => sql<{ revision: number; score: Score }[]>`select revision, score from songs where id = ${id}`,
    );
    if (!row) throw new ChangesetError(`No song ${id} in the database.`);
    return { id, revision: row.revision, score: row.score, source: "database" };
  }
  const source = link && !env ? link.origin : origin(env);
  const record = await get<SongRecord>(source, "/api/songs/" + encodeURIComponent(id));
  return { id, revision: record.revision, score: record.score, source };
}

function barRange(text: string | undefined, score: Score): [number, number] | undefined {
  if (!text) return undefined;
  const find = (ref: string) => {
    const m = /^#\d+$/.test(ref) ? Number(ref.slice(1)) - 1 : score.measures.findIndex((x) => x.label === ref);
    if (!score.measures[m])
      throw new ChangesetError(`No bar ${ref}. Use printed labels such as 9-16 or indices such as #3-#5.`);
    return m;
  };
  const [from, to = from] = text.trim().split(/\s*[-–]\s*/);
  return [find(from), find(to)];
}

async function main(argv: string[]) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      env: { type: "string" },
      bars: { type: "string" },
      find: { type: "string" },
      json: { type: "boolean" },
      out: { type: "string" },
      score: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, target] = positionals;
  if (!command || values.help) return console.log(usage);
  if (command === "songs") {
    const find = values.find?.toLowerCase();
    const songs =
      process.env.DATABASE_URL && !values.env
        ? await query(
            (sql) =>
              sql<
                { id: string; revision: number; title: string; composer: string }[]
              >`select id, revision, title, composer from songs order by title`,
          )
        : await get<{ id: string; title: string; composer: string; revision?: number }[]>(
            origin(values.env),
            "/api/songs",
          );
    for (const s of songs.filter((s) => !find || (s.title + " " + s.composer).toLowerCase().includes(find)))
      console.log(
        `${s.id}\t${s.revision ? "v" + s.revision + "\t" : ""}${s.title}${s.composer ? " — " + s.composer.replace(/\s*\n\s*/g, " / ") : ""}`,
      );
    return;
  }
  if (!target) throw new ChangesetError(usage);
  if (command === "dump") {
    const song = await loadSong(target, values.env);
    process.stdout.write(
      values.json
        ? JSON.stringify(song.score, null, 2) + "\n"
        : dumpScore(song.score, song, barRange(values.bars, song.score)),
    );
    return;
  }
  if (command === "plan") {
    const path = resolve(target);
    const text = await readFile(path, "utf8");
    const input = /\.json$/i.test(path) ? JSON.parse(text) : Bun.YAML.parse(text);
    const songId = (input as { song?: unknown })?.song;
    if (typeof songId !== "string") throw new ChangesetError("The changeset needs song: <id>.");
    const song = values.score ? await loadFile(resolve(values.score)) : await loadSong(songId, values.env);
    // A local file has no stored id or revision; check against the changeset's.
    const local = values.score && song.revision === 0;
    const meta = local ? { id: songId, revision: Number((input as { revision?: unknown }).revision) } : song;
    const source = song.source === "database" || song.source.startsWith("file:") ? origin(values.env) : song.source;
    const plan = buildPlan(song.score, meta, input, source);
    const stem = values.out
      ? resolve(values.out).replace(/\.(json|html)$/i, "")
      : join(dirname(path), basename(path, extname(path)) + ".plan");
    await writeFile(stem + ".json", JSON.stringify(plan, null, 2) + "\n");
    await writeFile(stem + ".html", planHtml(plan));
    console.log(planText(plan));
    console.log(`\nWrote ${stem}.json and ${stem}.html`);
    return;
  }
  if (command === "show") {
    const plan = planSchema.parse(JSON.parse(await readFile(target, "utf8")));
    console.log(planText(plan));
    return;
  }
  if (command === "lint") {
    const { runLint } = await import("./lint");
    process.exitCode = await runLint(resolve(target));
    return;
  }
  throw new ChangesetError(`Unknown command “${command}”.\n\n${usage}`);
}

try {
  await main(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof ChangesetError ? err.message : err);
  process.exit(1);
}
