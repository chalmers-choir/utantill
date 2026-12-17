#!/usr/bin/env bun
import { readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildPlan, ChangesetError, planSchema } from "@utantill/core/changeset";
import type { Song } from "@utantill/core/music";
import { dumpSong } from "@utantill/core/notation";
import { planHtml, planText } from "./report";

const usage = `Read Utantill scores and plan corrections. Reads are public. Nothing is written to the app.

  utantill songs [--env ENV] [--find TEXT]       List songs with their ids
  utantill dump SONG [--env ENV] [--bars 9-16]   Print a score as text (--json for the stored JSON)
  utantill plan CHANGESET.yaml [--env ENV]       Check a changeset and write PLAN.json and PLAN.html
        [--out PATH] [--song-file SONG.json]
  utantill show PLAN.json                        Print a plan's changes again

SONG is an id or a /library/ or /rehearse/ link. ENV is prod (default), local
(http://127.0.0.1:4174), dev (http://127.0.0.1:5173) or a URL. UTANTILL_URL sets the default.
Apply a plan in the editor: open the song, choose Open plan, review and Save changes.
See apps/cli/README.md for the changeset format.`;

const environments: Record<string, string> = {
  prod: "https://utantill.vercel.app",
  local: "http://127.0.0.1:4174",
  dev: "http://127.0.0.1:5173",
};

function origin(env?: string) {
  const value = env ?? process.env.UTANTILL_URL ?? "prod";
  const url = environments[value] ?? value;
  if (!/^https?:\/\//.test(url)) throw new ChangesetError(`Unknown environment “${value}”. Use prod, local, dev or a URL.`);
  return new URL(url).origin;
}

function songAddress(song: string, env?: string) {
  const link = /^https?:\/\//.test(song) ? new URL(song) : undefined;
  const id = link ? /\/(?:library|rehearse)\/([^/?#]+)/.exec(link.pathname)?.[1] : song;
  if (!id) throw new ChangesetError(`Cannot find a song id in ${song}.`);
  return { source: link && !env ? link.origin : origin(env), id: decodeURIComponent(id) };
}

async function get<T>(source: string, path: string): Promise<T> {
  const res = await fetch(source + path, { headers: { accept: "application/json" } });
  const body = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok || !body) throw new ChangesetError(`${source}${path}: ${body?.message ?? res.status + " " + res.statusText}`);
  return body;
}

const fetchSong = (source: string, id: string) => get<Song>(source, "/api/songs/" + encodeURIComponent(id));

function barRange(text: string | undefined, song: Song): [number, number] | undefined {
  if (!text) return undefined;
  const match = /^(\d+)(?:-(\d+))?$/.exec(text.trim());
  if (!match) throw new ChangesetError("--bars takes played bar numbers such as 9 or 9-16.");
  const count = song.boundaries.length - 1;
  return [Math.max(1, +match[1]) - 1, Math.min(count, +(match[2] ?? match[1])) - 1];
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
      "song-file": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, target] = positionals;
  if (!command || values.help) return console.log(usage);
  if (command === "songs") {
    const source = origin(values.env);
    const songs = await get<Pick<Song, "id" | "title" | "composer" | "revision">[]>(source, "/api/songs");
    const find = values.find?.toLowerCase();
    for (const s of songs.filter((s) => !find || (s.title + " " + s.composer).toLowerCase().includes(find)))
      console.log(`${s.id}\tv${s.revision}\t${s.title}${s.composer ? " — " + s.composer.replace(/\s*\n\s*/g, " / ") : ""}`);
    return;
  }
  if (!target) throw new ChangesetError(usage);
  if (command === "dump") {
    const { source, id } = songAddress(target, values.env);
    const song = await fetchSong(source, id);
    process.stdout.write(values.json ? JSON.stringify(song, null, 2) + "\n" : dumpSong(song, barRange(values.bars, song)));
    return;
  }
  if (command === "plan") {
    const path = resolve(target);
    const text = await readFile(path, "utf8");
    const input = /\.json$/i.test(path) ? JSON.parse(text) : Bun.YAML.parse(text);
    const songId = (input as { song?: unknown })?.song;
    if (typeof songId !== "string") throw new ChangesetError("The changeset needs song: <id>.");
    const source = values["song-file"] ? "file:" + resolve(values["song-file"]) : origin(values.env);
    const song = values["song-file"]
      ? (JSON.parse(await readFile(values["song-file"], "utf8")) as Song)
      : await fetchSong(source, songId);
    const plan = buildPlan(song, input, source.startsWith("file:") ? origin(values.env) : source);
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
  throw new ChangesetError(`Unknown command “${command}”.\n\n${usage}`);
}

try {
  await main(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof ChangesetError ? err.message : err);
  process.exit(1);
}
