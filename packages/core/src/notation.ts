import { keyName } from "./keySignature";
import { activeKeys, activeTimes, playOrder } from "./score/unroll";
import { formatPitch, parsePitch, type Pitch } from "./score/pitch";
import { measureTicks, TPQ } from "./score/ticks";
import type { Measure, Note, Part, Score, Syllable, Voice } from "./score/types";

// A plain-text view of the written score for agents and reviewers. Each
// written measure lists the notes of every voice, then one words line per
// verse. The same tokens are accepted by changesets, so a corrected measure
// can be copied back verbatim.
//
//   E4/q   pitch and duration     F#4/e.  dotted eighth
//   r/h    rest                   [C4 E4]/q  aligned divisi chord, first pitch is the main line
//   G4/q~  tied into the next note of the voice
//   durations: w h q e s t x (whole to 64th), dots, or quarter-note values such as 1/3 or 3
//
//   words  one token per note: _ no syllable, Glo- continues the word,
//          day__ holds the vowel (extender), a‿e two words on one note

const named: [string, number][] = [
  ["w", 4 * TPQ],
  ["h", 2 * TPQ],
  ["q", TPQ],
  ["e", TPQ / 2],
  ["s", TPQ / 4],
  ["t", TPQ / 8],
  ["x", TPQ / 16],
];
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export function formatDuration(ticks: number) {
  for (const [name, v] of named) {
    if (ticks === v) return name;
    if (ticks === v * 1.5) return name + ".";
    if (ticks === v * 1.75) return name + "..";
  }
  const g = gcd(ticks, TPQ);
  return TPQ / g === 1 ? String(ticks / TPQ) : `${ticks / g}/${TPQ / g}`;
}

// Ticks, or undefined when the text is not an exact duration.
export function parseDuration(text: string) {
  const name = /^([whqestx])(\.{0,2})$/.exec(text);
  if (name) return named.find(([n]) => n === name[1])![1] * [1, 1.5, 1.75][name[2].length];
  const fraction = /^(\d+)\/(\d+)$/.exec(text);
  const quarters = fraction ? +fraction[1] / +fraction[2] : /^\d+(\.\d+)?$/.test(text) ? +text : NaN;
  const ticks = quarters * TPQ;
  return ticks > 0 && Math.abs(ticks - Math.round(ticks)) < 1e-6 ? Math.round(ticks) : undefined;
}

export const pitchToken = (pitches: Pitch[]) =>
  pitches.length > 1 ? "[" + pitches.map(formatPitch).join(" ") + "]" : formatPitch(pitches[0]);

export function parsePitches(head: string) {
  const names = head.startsWith("[") && head.endsWith("]") ? head.slice(1, -1).split(/\s+/).filter(Boolean) : [head];
  const pitches = names.map(parsePitch);
  return pitches.length && pitches.every(Boolean) ? (pitches as Pitch[]) : undefined;
}

export function syllableToken(s: Syllable | undefined) {
  const text = s?.text.trim().replace(/\s+/g, "‿");
  if (!s || !text) return "_";
  return text + (s.syllabic === "begin" || s.syllabic === "middle" ? "-" : "") + (s.extend ? "__" : "");
}

export type WordToken = { text: string; continues: boolean; extend: boolean } | undefined;
// Tokens of a words line. "Glo-ry" is read as "Glo- ry".
export function parseWords(text: string): WordToken[] {
  return text
    .trim()
    .replace(/-(?=[^\s_-])/gu, "- ")
    .split(/\s+/u)
    .filter(Boolean)
    .map((token) => {
      if (token === "_") return undefined;
      const extend = token.length > 2 && token.endsWith("__");
      const body = extend ? token.slice(0, -2) : token;
      const continues = body.length > 1 && body.endsWith("-");
      return { text: (continues ? body.slice(0, -1) : body).replace(/‿/g, " "), continues, extend };
    });
}

// How a written measure is addressed: its printed label, or #index when the
// label is missing or printed more than once.
export function measureRef(score: Score, m: number) {
  const label = score.measures[m].label;
  return label && score.measures.filter((x) => x.label === label).length === 1 ? label : "#" + (m + 1);
}

export type VoiceLine = { part: Part; voice: Voice; divisi: boolean; accompaniment: boolean };
export function voiceLines(score: Score): VoiceLine[] {
  return score.parts.flatMap((part) =>
    part.voices.map((voice, i) => ({ part, voice, divisi: i > 0, accompaniment: part.role === "accompaniment" })),
  );
}
export const lineName = (l: VoiceLine) =>
  l.voice.name + (l.accompaniment ? " (accompaniment)" : l.divisi ? " (divisi)" : "");

export function notesByMeasure(score: Score, voice: Voice) {
  const by = score.measures.map(() => [] as Note[]);
  for (const n of voice.notes) by[n.m]?.push(n);
  return by;
}

export type MeasureTokens = { notes: string[]; words: Record<string, string[]> };
// Tokens for one voice in one written measure. `notes` are that voice's notes
// in the measure, in order.
export function measureTokens(measure: Measure, notes: Note[]): MeasureTokens {
  const out: string[] = [];
  let cursor = 0;
  for (const n of notes) {
    if (n.offset > cursor) out.push("r/" + formatDuration(n.offset - cursor));
    out.push(pitchToken(n.pitches) + "/" + formatDuration(n.duration) + (n.tie ? "~" : ""));
    cursor = Math.max(cursor, n.offset + n.duration);
  }
  if (measure.length > cursor) out.push("r/" + formatDuration(measure.length - cursor));
  const verses = [...new Set(notes.flatMap((n) => Object.keys(n.lyrics ?? {})))].sort();
  return {
    notes: out,
    words: Object.fromEntries(verses.map((v) => [v, notes.map((n) => syllableToken(n.lyrics?.[v]))])),
  };
}

export const tokenLines = (t: MeasureTokens) => [
  "notes     " + t.notes.join(" "),
  ...Object.entries(t.words).map(([v, w]) => `words v${v}  ` + w.join(" ")),
];

const jumpText = (j: NonNullable<Measure["jump"]>) =>
  (j.to === "start" ? "D.C." : "D.S.") + (j.until === "end" ? "" : " al " + j.until);

// Form marks printed on a written measure, in reading order.
export function measureMarks(score: Score, m: number) {
  const x = score.measures[m];
  return [
    x.repeatStart && "|:",
    x.ending && "ending " + x.ending.join(","),
    x.segno && "segno",
    x.coda && "coda",
    x.repeatEnd && ":|" + (x.repeatEnd > 2 ? " x" + x.repeatEnd : ""),
    x.toCoda && "to coda",
    x.fine && "fine",
    x.jump && jumpText(x.jump),
  ].filter((v): v is string => !!v);
}

function measureHeader(score: Score, m: number, time: { beats: number; unit: number }) {
  const x = score.measures[m];
  const tempos = score.tempos
    .filter((t) => t.m === m)
    .map(
      (t) =>
        `tempo ${t.bpm}${t.offset ? " at " + formatDuration(t.offset) : ""}${t.ramp ? " over " + formatDuration(t.ramp) : ""}`,
    );
  const sing = (score.verseMap ?? []).filter((v) => v.m === m).map((v) => `pass ${v.pass} sings v${v.verse}`);
  const ref = measureRef(score, m);
  return [
    "bar " + ref + (ref.startsWith("#") && x.label ? ` (printed ${x.label})` : ""),
    `${time.beats}/${time.unit}`,
    x.length !== measureTicks(time) && "length " + formatDuration(x.length),
    x.key && "key " + keyName(x.key),
    ...measureMarks(score, m),
    ...tempos,
    ...sing,
  ]
    .filter(Boolean)
    .join(" · ");
}

// The played order as runs of written measures, e.g. "1-8, 1-6, 7a-8a, 9-16".
export function formSummary(score: Score) {
  const runs: [number, number][] = [];
  for (const { m } of playOrder(score)) {
    const last = runs.at(-1);
    if (last && m === last[1] + 1) last[1] = m;
    else runs.push([m, m]);
  }
  return runs.map(([a, b]) => measureRef(score, a) + (a === b ? "" : "-" + measureRef(score, b))).join(", ");
}

export function dumpScore(score: Score, meta: { id: string; revision: number }, range?: [number, number]) {
  const lines = voiceLines(score);
  const times = activeTimes(score);
  const count = score.measures.length;
  const [from, to] = range ?? [0, count - 1];
  const width = Math.max(...lines.map((l) => lineName(l).length), 5) + 2;
  const by = lines.map((l) => notesByMeasure(score, l.voice));
  const people = [
    score.composer,
    score.lyricist && "words " + score.lyricist,
    score.arranger && "arr. " + score.arranger,
  ];
  const out = [
    `# ${score.title}${
      people.some(Boolean)
        ? " — " +
          people
            .filter(Boolean)
            .join(" / ")
            .replace(/\s*\n\s*/g, " / ")
        : ""
    }`,
    `# song: ${meta.id}  revision: ${meta.revision}  key: ${keyName(activeKeys(score)[0])}  bpm: ${score.bpm}  bars: ${count} written, ${playOrder(score).length} played`,
    `# form: ${formSummary(score)}${score.throughs > 1 ? `  (the whole form ${score.throughs} times)` : ""}`,
    `# voices: ${lines.map(lineName).join(" | ")}`,
    "# Bars are written measures by printed label (#n where a label repeats). Repeats and endings are marks, not copies.",
    "# Tokens: E4/q note, r/h rest, F#4/e. dotted, [C4 E4]/q divisi chord, G4/q~ tied to the next note.",
    "# words vN: verse N, one token per note: _ none, Glo- continues, day__ extender, a‿e two words on one note.",
  ];
  for (let m = Math.max(0, from); m <= Math.min(count - 1, to); m++) {
    out.push("", measureHeader(score, m, times[m]));
    lines.forEach((line, i) => {
      // Divisi voices are listed only where they sing.
      if (line.divisi && !by[i][m].length) return;
      tokenLines(measureTokens(score.measures[m], by[i][m])).forEach((text, k) =>
        out.push("  " + (k ? "" : lineName(line)).padEnd(width) + text),
      );
    });
  }
  return out.join("\n") + "\n";
}
