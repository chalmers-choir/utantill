import { z } from "zod";
export const voiceList = z
  .array(z.string().trim().min(1).max(48))
  .min(1)
  .max(16)
  .refine((names) => new Set(names).size === names.length);
export const tempoList = z
  .array(
    z.object({
      start: z.number().nonnegative(),
      end: z.number().nonnegative(),
      bpm: z.number().int().min(40).max(160),
    }),
  )
  .max(5000)
  .refine((items) =>
    items.every(
      (m, i) => m.end >= m.start && (!i || (m.start > items[i - 1].start && m.start >= items[i - 1].end)),
    ),
  );
export const voiceSchema = z.object({
  extra: z.array(z.object({ name: z.string(), midi: z.number(), line: z.number() })).optional(),
  name: z.string(),
  explicit: z.boolean().optional(),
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
  notes: z.array(z.object({ note: voiceSchema, score: counts, attempts: z.number(), misses: z.number() })),
});
const row = z.object({
  id: z.number(),
  played: z.string(),
  seconds: z.number(),
  part: z.string(),
  title: z.string(),
  song: z.string(),
  mix: z
    .object({
      voices: voiceList.optional(),
      revision: z.number(),
      bpm: z.number(),
      beat: z.number(),
      duration: z.number(),
    })
    .nullable(),
  accuracy: z.number().nullable(),
});
export const reportSchema = z.object({ groups: z.array(group), recordings: z.array(row) });
export type Report = z.infer<typeof reportSchema>;
