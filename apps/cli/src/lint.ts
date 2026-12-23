import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Decision } from "@utantill/core/api";
import { scoreProblem, unroll } from "@utantill/core/score";
import { interpret, parse, summary } from "../../api/src/features/library/import";
import { unpack } from "../../api/src/features/library/import/parse";

// How to fix the source in the two editors choirs use most.
type Hint = { musescore: string; sibelius: string };
const hints: Record<string, Hint> = {
  "part-role": {
    musescore:
      "Delete the accompaniment in the Instruments panel if it should not play along, or name the part after its instrument.",
    sibelius: "Home → Instruments → Add or Remove to delete it, or name the staff after its instrument.",
  },
  divisi: {
    musescore: "Give each sung line its own staff: select the staff, Tools → Explode.",
    sibelius: "Give each sung line its own staff: select the passage, Arrange → Explode.",
  },
  voicing: {
    musescore:
      "Name each part (Soprano, Alto, Tenor, Bass, or Tenor 1 …) in the Instruments panel → Staff/part properties.",
    sibelius:
      "Name each staff (Soprano, Alto, Tenor, Bass, or Tenor 1 …): Home → Instruments → Add or Remove → Change name.",
  },
  "verse-line": {
    musescore:
      "Enter each verse on its own lyric line under verse 1 (Ctrl+↓ moves to the next verse) and keep other text out of the lyrics.",
    sibelius:
      "Enter each verse on its own lyric line (Text → Lyrics → Lyrics line 2 …); use plain text for chorus or above-staff words.",
  },
  "stacked-verses": {
    musescore: "If only a section repeats, add real repeat barlines or voltas from Palettes → Repeats & jumps.",
    sibelius:
      "If only a section repeats, add repeat barlines (Notations → Barline) and voltas (Notations → Lines → Repeat endings).",
  },
  jump: {
    musescore:
      "Use the D.C., D.S., Fine, Segno, Coda and To Coda marks from Palettes → Repeats & jumps, not plain text.",
    sibelius:
      "Use Text → Repeat (D.C., D.S., Fine) and Notations → Symbols (segno, coda) so the playback marks are exported.",
  },
  tempo: {
    musescore: "Add a metronome mark from Palettes → Tempo at the start and at every tempo change.",
    sibelius: "Add a metronome mark with Text → Tempo (e.g. ♩ = 88) at the start and at every tempo change.",
  },
  "concert-pitch": {
    musescore: "Turn on Concert pitch in the toolbar before exporting.",
    sibelius: "Switch off Home → Transposing Score before exporting.",
  },
  "measure-length": {
    musescore:
      "Write a pickup as a shortened first measure (right-click → Measure properties → Actual duration) and fix corrupted measures, which MuseScore reports when opening the file.",
    sibelius:
      "Write a pickup as a shortened first bar (Create → Bar → Other → Irregular) and check bars with too many or too few beats.",
  },
  "snap-durations": {
    musescore: "Usually harmless. Re-export as MusicXML to get exact tuplet durations.",
    sibelius: "Usually harmless; Sibelius writes tuplets in 256 divisions.",
  },
  "verse-labels": {
    musescore: "Put verse numbers in a text element or the lyric's verse number property, not in the syllable.",
    sibelius: "Put verse numbers in a separate text, not in the first syllable.",
  },
  "shared-lyrics": {
    musescore: "Enter lyrics under every staff and voice that sings them.",
    sibelius: "Enter lyrics under every staff and voice that sings them (Text → Lyrics).",
  },
  "octave-transposition": {
    musescore:
      "Check the tenor octave. Open a Sibelius export in Sibelius rather than MuseScore, or override this decision.",
    sibelius: "Use the Tenor instrument (octave-treble clef) rather than an octave transposition.",
  },
};

// Info decisions that still point at something better fixed in the source.
const structural = new Set(["divisi", "verse-line", "stacked-verses", "shared-lyrics", "verse-labels"]);

function print(d: Decision) {
  const tag = d.severity === "warning" ? "warning" : "info   ";
  const lines = [`${tag}  ${d.summary}`];
  if (d.detail) lines.push(`         ${d.detail}`);
  const hint = hints[d.rule];
  if (hint && (d.severity === "warning" || structural.has(d.rule))) {
    lines.push(`         MuseScore 4: ${hint.musescore}`);
    lines.push(`         Sibelius:    ${hint.sibelius}`);
  }
  if (d.options)
    lines.push(
      `         override ${d.key} = ${d.options.map((o) => (o.value === d.value ? `[${o.value}]` : o.value)).join(" | ")}`,
    );
  console.log(lines.join("\n"));
}

async function source(path: string): Promise<[string, Uint8Array]> {
  const bytes = new Uint8Array(await readFile(path));
  if (!/\.zip$/i.test(path)) return [basename(path), bytes];
  const scores = unpack(bytes).filter(([name]) => /\.(musicxml|xml|mxl)$/i.test(name) && !name.includes("META-INF/"));
  if (scores.length !== 1) throw new Error("Include exactly one .musicxml, .xml or .mxl score in the ZIP.");
  return scores[0];
}

// Reads a local MusicXML, MXL or ZIP file the way the importer does and
// prints every decision with a hint for fixing the source. Returns the exit code.
export async function runLint(path: string): Promise<number> {
  try {
    const [file, bytes] = await source(path);
    const { score, decisions } = interpret(parse(file, bytes));
    const problem = scoreProblem(score);
    console.log(`${file}: ${score.title}`);
    if (!problem) console.log(summary(score, unroll(score, { id: "", revision: 0 }), decisions).detail);
    console.log("");
    for (const d of [...decisions].sort((a, b) => Number(b.severity === "warning") - Number(a.severity === "warning")))
      print(d);
    if (problem) {
      console.error(`error    ${problem}`);
      return 1;
    }
    const warnings = decisions.filter((d) => d.severity === "warning").length;
    console.log(`\n${decisions.length} decisions, ${warnings} warnings. The score can be imported.`);
    return 0;
  } catch (error) {
    console.error(`error    ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (import.meta.main) process.exit(await runLint(process.argv[2] ?? ""));
