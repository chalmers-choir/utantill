import { z } from "zod";
import type { AssetCheck } from "./music";
import type { Score } from "./score";

// Shared contract between the API and the web app.

export const visibilitySchema = z.enum(["public", "members", "editors"]);
export type Visibility = z.infer<typeof visibilitySchema>;

export type SongSummary = {
  id: string;
  title: string;
  composer: string;
  visibility: Visibility;
  // Vocal line names in order, for part pickers in the library.
  lines: string[];
  updatedAt: string;
};

// A stored song. `score` is authoritative; play it with unroll(score, record).
export type SongRecord = {
  id: string;
  revision: number;
  visibility: Visibility;
  score: Score;
  assets: AssetCheck[];
  // Content hash of the archived source bundle, if the song was imported.
  source?: string;
  // The decisions the importer made, kept for review after import.
  decisions?: Decision[];
  updatedAt: string;
};

// One interpretation the importer made that a person may want to check or
// override. Overrides are sent back as { [decision.key]: optionValue }.
export type Decision = {
  key: string;
  rule: string;
  summary: string;
  detail?: string;
  // Written measure indices the decision concerns, inclusive.
  measures?: [number, number];
  severity: "info" | "warning";
  options?: { value: string; label: string }[];
  value?: string;
};
export type ImportOverrides = Record<string, string>;

// What the importer returns for a source bundle.
export type ImportResult = {
  score: Score;
  assets: AssetCheck[];
  decisions: Decision[];
};

export const commentAnchorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("song") }),
  // A written measure, for every voice or one voice.
  z.object({
    kind: z.literal("measure"),
    measure: z.string().min(1).max(64),
    voice: z.string().min(1).max(64).optional(),
  }),
  z.object({ kind: z.literal("note"), voice: z.string().min(1).max(64), note: z.string().min(1).max(64) }),
]);
export type CommentAnchor = z.infer<typeof commentAnchorSchema>;
export const commentBodySchema = z.string().trim().min(1).max(4000);

export type Comment = {
  id: number;
  songId: string;
  anchor: CommentAnchor;
  body: string;
  author: { id: string; name: string };
  createdAt: string;
  resolved: boolean;
  // The signed-in user may edit or delete it (author or editor).
  mine: boolean;
};

export type Setlist = {
  id: string;
  title: string;
  date?: string;
  notes?: string;
  songs: { songId: string; title: string; note?: string }[];
};
