#!/usr/bin/env bun
// Imports every MusicXML file in the corpus with the staged importer, writes
// full outputs to .corpus/new/ and compares the played tracks with the old
// importer's outputs in .corpus/legacy/. Writes tests/corpus-summary.txt.
// Usage: bun run corpus [--only TEXT]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { importScore } from "../apps/api/src/features/library/import";
import type { Performance, Score } from "@utantill/core/score";

type LegacyNote = { name: string; start: number; duration: number; word: string };
type Legacy = {
  error?: string;
  tracks: LegacyNote[][];
  backing?: { channel: number; notes: LegacyNote[] }[];
  boundaries: number[];
};

const root = join(import.meta.dir, "..");
const corpus = process.env.UTANTILL_CORPUS ?? join(homedir(), "Downloads/MusicXML");
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : undefined;
const out = join(root, ".corpus/new");
mkdirSync(out, { recursive: true });

const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
const show = (n: LegacyNote | undefined) =>
  n ? `${n.name}@${+n.start.toFixed(3)}+${+n.duration.toFixed(3)}"${n.word}"` : "nothing";

function compare(legacy: Legacy, p: Performance): string {
  if (legacy.error) return "legacy failed: " + legacy.error;
  if (legacy.boundaries.length !== p.boundaries.length)
    return `played bars ${p.boundaries.length - 1} vs legacy ${legacy.boundaries.length - 1}`;
  const bar = legacy.boundaries.findIndex((b, i) => !near(b, p.boundaries[i]));
  if (bar >= 0) return `bar ${bar + 1} starts at ${p.boundaries[bar]} vs legacy ${legacy.boundaries[bar]}`;
  const main = p.lines.flatMap((l, i) => (l.divisi ? [] : [i]));
  if (main.length !== legacy.tracks.length) return `${main.length} lines vs legacy ${legacy.tracks.length}`;
  const pairs: [string, LegacyNote[], LegacyNote[]][] = main.map((t, i) => [
    p.lines[t].name,
    legacy.tracks[i],
    p.tracks[t],
  ]);
  // Legacy kept independent divisi per host line; match them by host.
  const divisi = main.flatMap((t) => p.lines.flatMap((l, i) => (l.divisi && l.part === p.lines[t].part ? [i] : [])));
  const backing = main.flatMap((_, i) => (legacy.backing ?? []).filter((b) => b.channel === i));
  if (divisi.length !== backing.length) return `${divisi.length} divisi voices vs legacy ${backing.length}`;
  backing.forEach((b, i) => pairs.push([p.lines[divisi[i]].name, b.notes, p.tracks[divisi[i]]]));
  for (const [name, old, now] of pairs) {
    const i = old.findIndex((n, k) => {
      const m = now[k];
      return !m || n.name !== m.name || !near(n.start, m.start) || !near(n.duration, m.duration) || n.word !== m.word;
    });
    if (i >= 0) {
      const barOf = (n?: LegacyNote) => (n ? p.boundaries.findIndex((b) => b > n.start + 1e-6) : -1);
      return `${name} note ${i + 1} (bar ${barOf(old[i])}): ${show(now[i])} vs legacy ${show(old[i])}`;
    }
    if (now.length > old.length) return `${name}: extra note ${show(now[old.length])}`;
  }
  return "";
}

const verses = (s: Score) =>
  new Set(
    s.parts.flatMap((p) =>
      p.voices.flatMap((v) =>
        v.notes.flatMap((n) =>
          Object.entries(n.lyrics ?? {})
            .filter(([, x]) => x.text)
            .map(([k]) => k),
        ),
      ),
    ),
  ).size;

const lines: string[] = [];
const counts = { ok: 0, error: 0, match: 0 };
for (const file of readdirSync(corpus).sort()) {
  if (!/\.(xml|musicxml|mxl)$/i.test(file) || (only && !file.includes(only))) continue;
  const legacyPath = join(root, ".corpus/legacy", file + ".json");
  const legacy: Legacy | undefined = existsSync(legacyPath) ? JSON.parse(readFileSync(legacyPath, "utf8")) : undefined;
  try {
    const { score, decisions, performance } = importScore(file, new Uint8Array(readFileSync(join(corpus, file))));
    writeFileSync(join(out, file + ".json"), JSON.stringify({ score, decisions }, null, 1));
    const difference = legacy ? compare(legacy, performance) : "no legacy output";
    counts.ok++;
    if (!difference) counts.match++;
    lines.push(
      [
        file,
        "ok",
        `${score.measures.length} measures`,
        `${performance.boundaries.length - 1} played`,
        `${performance.lines.length} lines`,
        `${verses(score)} verses`,
        `${decisions.length} decisions`,
        difference ? "differs: " + difference : "matches legacy",
      ].join(" | "),
    );
  } catch (error) {
    counts.error++;
    const message = error instanceof Error ? error.message : String(error);
    writeFileSync(join(out, file + ".json"), JSON.stringify({ error: message }));
    lines.push([file, "error", message].join(" | "));
  }
}
const total = `${counts.ok + counts.error} files · ${counts.ok} ok · ${counts.error} errors · ${counts.match} match legacy`;
if (!only) writeFileSync(join(root, "tests/corpus-summary.txt"), [total, ...lines].join("\n") + "\n");
console.log(lines.filter((l) => !l.endsWith("matches legacy")).join("\n"));
console.log(total);
