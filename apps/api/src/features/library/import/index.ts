import type { Decision, ImportOverrides, ImportResult } from "@utantill/core/api";
import type { AssetCheck } from "@utantill/core/music";
import { scoreProblem, unroll, type Performance, type Score } from "@utantill/core/score";
import { log } from "../../../log";
import { inspect } from "./checks";
import { interpret } from "./interpret";
import { check, parse, unpack } from "./parse";

export { parse } from "./parse";
export { interpret } from "./interpret";

const MAX_PLAYED_NOTES = 30000;

// parse → interpret → validate. Throws a readable error when the score
// cannot be used.
export function importScore(file: string, bytes: Uint8Array, overrides: ImportOverrides = {}) {
  const { score, decisions } = interpret(parse(file, bytes), overrides);
  const problem = scoreProblem(score);
  check(!problem, problem);
  const performance = unroll(score, { id: "", revision: 0 });
  check(performance.tracks.flat().length <= MAX_PLAYED_NOTES, "Score exceeds 30,000 notes.");
  return { score, decisions, performance };
}

export function summary(score: Score, performance: Performance, decisions: Decision[]): AssetCheck {
  const lines = performance.lines.filter((l) => !l.divisi);
  const accompaniment = score.parts.filter((p) => p.role === "accompaniment").length;
  const warnings = decisions.filter((d) => d.severity === "warning").length;
  return {
    file: "",
    status: "score",
    detail: [
      `${score.measures.length} written measures`,
      `${performance.boundaries.length - 1} played`,
      `${performance.tracks.flat().length} notes`,
      lines.map((l) => l.name).join(", "),
      ...(lines.length < performance.lines.length ? [`${performance.lines.length - lines.length} divisi voices`] : []),
      ...(accompaniment ? [`${accompaniment} accompaniment staves`] : []),
      ...(score.throughs > 1 ? [`sung through ${score.throughs} times`] : []),
      ...(warnings ? [`${warnings} warnings to review`] : []),
    ].join(" · "),
  };
}

function findScore(entries: [string, Uint8Array][]) {
  const scores = entries.filter(([name]) => /\.(musicxml|xml|mxl)$/i.test(name) && !name.includes("META-INF/"));
  check(scores.length === 1, "Include exactly one .musicxml, .xml or .mxl score in the ZIP.");
  return scores[0];
}

// Reads a source bundle (a ZIP holding one MusicXML/MXL score and optional
// MIDI, audio or PDF files) and returns the written score, asset checks and
// the decisions made.
export async function importBundle(zip: Uint8Array, overrides: ImportOverrides = {}): Promise<ImportResult> {
  const entries = unpack(zip);
  const source = findScore(entries);
  const { score, decisions, performance } = importScore(source[0], source[1], overrides);
  const assets: AssetCheck[] = [{ ...summary(score, performance, decisions), file: source[0] }];
  for (const entry of entries) {
    if (entry === source) continue;
    try {
      assets.push(await inspect(performance, ...entry));
    } catch (error) {
      log.warn("song.import_file_unreadable", { err: error });
      assets.push({
        file: entry[0],
        status: "mismatch",
        detail: "Cannot read this file. Check its format or remove it.",
      });
    }
  }
  return { score, assets, decisions };
}
