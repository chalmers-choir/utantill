import { midiOf, validPitch } from "./pitch";
import { scoreSchema, type Score } from "./types";
import { playOrder } from "./unroll";

export const MAX_NOTES = 30000;
export const MAX_VOCAL_LINES = 16;

const label = (score: Score, m: number) => score.measures[m]?.label || String(m + 1);

// A description of the first structural problem, or "" when the score is sound.
// Shape is checked by scoreSchema; this checks what a schema cannot.
export function scoreProblem(score: Score): string {
  const parsed = scoreSchema.safeParse(score);
  if (!parsed.success)
    return "Invalid score: " + parsed.error.issues[0]?.path.join(".") + " " + parsed.error.issues[0]?.message;
  const { measures, parts } = score;
  if (!measures[0].time || !measures[0].key) return "The first measure needs a time signature and key.";
  const ids = new Set<string>();
  const unique = (id: string) => (ids.has(id) ? false : (ids.add(id), true));
  for (const m of measures) if (!unique(m.id)) return "Duplicate measure id " + m.id;
  const vocal = parts.filter((p) => p.role === "voice").flatMap((p) => p.voices).length;
  if (!vocal) return "The score needs at least one vocal line.";
  if (vocal > MAX_VOCAL_LINES) return `Found ${vocal} vocal lines. The limit is ${MAX_VOCAL_LINES}.`;
  let count = 0;
  for (const part of parts) {
    if (!unique(part.id)) return "Duplicate part id " + part.id;
    for (const voice of part.voices) {
      if (!unique(voice.id)) return "Duplicate voice id " + voice.id;
      let previous = { m: -1, end: 0 };
      for (const [i, n] of voice.notes.entries()) {
        if (!unique(n.id)) return "Duplicate note id " + n.id;
        const measure = measures[n.m];
        if (!measure) return `${voice.name}: a note refers to a missing measure.`;
        if (n.offset + n.duration > measure.length)
          return `${voice.name}, bar ${label(score, n.m)}: a note runs past the barline. Split it with a tie.`;
        if (n.m < previous.m || (n.m === previous.m && n.offset < previous.end))
          return `${voice.name}, bar ${label(score, n.m)}: notes overlap or are out of order.`;
        if (!n.pitches.every(validPitch)) return `${voice.name}, bar ${label(score, n.m)}: invalid pitch.`;
        const next = voice.notes[i + 1];
        if (n.tie && next && midiOf(next.pitches[0]) !== midiOf(n.pitches[0]))
          return `${voice.name}, bar ${label(score, n.m)}: a tie joins different pitches.`;
        previous = { m: n.m, end: n.offset + n.duration };
        count++;
      }
    }
  }
  if (count > MAX_NOTES) return `Score exceeds ${MAX_NOTES.toLocaleString("en")} notes.`;
  for (const t of score.tempos)
    if (!measures[t.m] || t.offset >= measures[t.m].length) return "A tempo mark lies outside its measure.";
  for (const v of score.verseMap ?? []) if (!measures[v.m]) return "A verse override refers to a missing measure.";
  if (measures.some((m) => m.jump?.to === "segno") && !measures.some((m) => m.segno)) return "D.S. needs a segno.";
  if (measures.some((m) => m.toCoda) && !measures.some((m) => m.coda)) return "To coda needs a coda.";
  try {
    playOrder(score);
  } catch (error) {
    return error instanceof Error ? error.message : "The form cannot be played.";
  }
  return "";
}
