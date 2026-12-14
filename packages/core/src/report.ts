import { z } from "zod";
export const voiceSchema = z.object({
  extra: z.array(z.object({ name: z.string(), midi: z.number(), line: z.number() })).optional(),
  name: z.string(),
  word: z.string(),
  line: z.number().int(),
  midi: z.number().int(),
  start: z.number().nonnegative(),
  duration: z.number().positive(),
  bar: z.number().int().nonnegative(),
  cents: z.number().int().min(-100).max(100),
});
const counts = z.object({
  heard: z.number(),
  points: z.number(),
  signed: z.number(),
  absolute: z.number(),
  flat: z.number(),
  sharp: z.number(),
});
const group = z.object({
  song: z.string(),
  title: z.string(),
  part: z.string(),
  total: counts,
  boundaries: z.array(z.number()),
  notes: z.array(
    z.object({ note: voiceSchema, score: counts, attempts: z.number(), misses: z.number() }),
  ),
});
const row = z.object({
  id: z.number(),
  played: z.string(),
  seconds: z.number(),
  part: z.string(),
  title: z.string(),
  song: z.string(),
  mix: z.object({
    revision: z.number(),
    bpm: z.number(),
    beat: z.number(),
    duration: z.number(),
  }).nullable(),
  accuracy: z.number().nullable(),
});
export const reportSchema = z.object({ groups: z.array(group), recordings: z.array(row) });
export type Report = z.infer<typeof reportSchema>;
