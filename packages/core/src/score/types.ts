import { z } from "zod";
import { steps } from "./pitch";

// The stored score is the score as written. Repeats, endings, jumps and
// verses stay structural; `unroll` computes the played timeline from them.
// Positions are integer ticks (see ticks.ts), counted from the start of the
// written measure. Measure and note indices are zero-based.
export const SCHEMA_VERSION = 1;

const id = z.string().min(1).max(64);
const tick = z.number().int().nonnegative();

export const pitchSchema = z.object({
  step: z.enum(steps),
  alter: z.number().int().min(-2).max(2),
  octave: z.number().int().min(0).max(8),
});

export const keySchema = z.object({
  fifths: z.number().int().min(-7).max(7),
  mode: z.enum(["major", "minor"]),
});

export const timeSchema = z.object({
  groups: z.array(z.number().int().positive()).max(32).optional(),
  beats: z.number().int().min(1).max(32),
  unit: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16)]),
});

export const syllableSchema = z.object({
  text: z.string().max(80),
  // begin and middle continue into the next syllable with a hyphen.
  syllabic: z.enum(["single", "begin", "middle", "end"]).default("single"),
  // An extender line: the vowel is held through the following notes.
  extend: z.boolean().optional(),
});

export const jumpSchema = z.object({
  to: z.enum(["start", "segno"]),
  // al fine, al coda, or play on to the end.
  until: z.enum(["end", "fine", "coda"]),
});

export const measureSchema = z.object({
  id,
  // The printed number, e.g. "12" or "12a".
  label: z.string().max(16),
  // Actual length. Shorter than the time signature for a pickup or a split bar.
  length: z.number().int().positive(),
  // Set where a signature is printed; the first measure must have both.
  time: timeSchema.optional(),
  key: keySchema.optional(),
  repeatStart: z.boolean().optional(),
  // A backward repeat at the end of this measure, with the total number of passes.
  repeatEnd: z.number().int().min(2).max(8).optional(),
  // Volta bracket: the passes this measure is played in.
  ending: z.array(z.number().int().min(1).max(8)).min(1).optional(),
  segno: z.boolean().optional(),
  // The coda section starts here.
  coda: z.boolean().optional(),
  // "To coda" at the end of this measure, taken after a jump.
  toCoda: z.boolean().optional(),
  // "Fine" at the end of this measure, taken after a jump.
  fine: z.boolean().optional(),
  // D.C. or D.S. at the end of this measure.
  jump: jumpSchema.optional(),
});

// Written value in quarters, independent of elapsed ticks.
const writtenSchema = z.object({
  value: z.number().positive().max(16),
  dots: z.number().int().min(0).max(4).optional(),
  actual: z.number().int().positive().optional(),
  normal: z.number().int().positive().optional(),
  bracket: z.boolean().optional(),
  tuplet: z.enum(["start", "stop"]).optional(),
  beams: z.array(z.string().max(20)).max(8).optional(),
});
export type Written = z.infer<typeof writtenSchema>;
export const noteSchema = z.object({
  id,
  m: z.number().int().nonnegative(),
  offset: tick,
  duration: z.number().int().positive(),
  // The first pitch is the line itself. Further pitches are an aligned divisi
  // chord: the voice splits with the same rhythm.
  written: writtenSchema.optional(),
  pitches: z.array(pitchSchema).min(1).max(8),
  // Tied into the next note of this voice.
  ties: z.array(z.number().int().min(0).max(7)).max(8).optional(),
  tie: z.boolean().optional(),
  // Syllables by verse number ("1", "2", ...).
  lyrics: z.record(z.string().regex(/^[1-9]$/), syllableSchema).optional(),
  // Intonation offset for the main pitch, in cents.
  cents: z.number().int().min(-100).max(100).optional(),
  // The editor chose this spelling; don't respell to fit the key.
  explicit: z.boolean().optional(),
});

export const clefSchema = z.enum(["treble", "treble8", "bass"]);

const markSchema = z.object({
  m: tick,
  offset: tick,
  kind: z.enum(["words", "rehearsal", "clef", "grace", "slur", "articulation", "dynamic", "wedge"]),
  value: z.string().max(160),
  pitch: pitchSchema.optional(),
  number: z.string().max(16).optional(),
});
export type StaffMark = z.infer<typeof markSchema>;
export const voiceSchema = z.object({
  id,
  name: z.string().trim().min(1).max(48),
  notes: z.array(noteSchema),
  marks: z.array(markSchema).optional(),
  rests: z.array(z.object({ m: tick, offset: tick, duration: tick.positive(), written: writtenSchema })).optional(),
});

// A part is one staff. Its first voice is the main line. Further voices are
// divisi with their own rhythm, usually only for a few bars.
export const partSchema = z.object({
  id,
  name: z.string().trim().min(1).max(48),
  role: z.enum(["voice", "accompaniment"]),
  clef: clefSchema,
  voices: z.array(voiceSchema).min(1).max(8),
});

export const tempoMarkSchema = z.object({
  m: z.number().int().nonnegative(),
  offset: tick,
  bpm: z.number().int().min(20).max(300),
  // A ramp reaching bpm after this many ticks (rit. or accel.). Absent means
  // an immediate change. The target holds until the next mark.
  ramp: z.number().int().positive().optional(),
});

export const scoreSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  title: z.string().trim().min(1).max(300),
  composer: z.string().max(300).default(""),
  lyricist: z.string().max(300).optional(),
  arranger: z.string().max(300).optional(),
  bpm: z.number().int().min(20).max(300),
  measures: z.array(measureSchema).min(1).max(2000),
  parts: z.array(partSchema).min(1).max(24),
  tempos: z.array(tempoMarkSchema).max(5000).default([]),
  // Play the whole form this many times, one verse per time through. Used for
  // stacked verses printed without repeat marks.
  throughs: z.number().int().min(1).max(8).default(1),
  // Sing `verse` on the `pass`th time `m` is played, instead of verse = pass.
  verseMap: z
    .array(
      z.object({
        m: z.number().int().nonnegative(),
        pass: z.number().int().min(1),
        verse: z.number().int().min(1).max(9),
      }),
    )
    .max(4000)
    .optional(),
});

export type Score = z.infer<typeof scoreSchema>;
export type ScoreInput = z.input<typeof scoreSchema>;
export type Measure = z.infer<typeof measureSchema>;
export type Part = z.infer<typeof partSchema>;
export type Voice = z.infer<typeof voiceSchema>;
export type Note = z.infer<typeof noteSchema>;
export type Syllable = z.infer<typeof syllableSchema>;
export type TempoMark = z.infer<typeof tempoMarkSchema>;
export type TimeSignature = z.infer<typeof timeSchema>;
export type Clef = z.infer<typeof clefSchema>;
export type Jump = z.infer<typeof jumpSchema>;
