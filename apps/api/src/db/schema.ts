import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import type { CommentAnchor, Decision } from "@utantill/core/api";
import type { AssetCheck } from "@utantill/core/music";
import type { Score } from "@utantill/core/score";
import type { Segment, Take } from "@utantill/core/take";

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
  fromDriver: (value) => new Uint8Array(value),
});
const stamp = (name: string) => timestamp(name, { withTimezone: true, mode: "string" }).defaultNow().notNull();

export const visibility = pgEnum("visibility", ["public", "members", "editors"]);

// Archived upload bundles, content addressed. The bytes live in the BlobStore.
export const sources = pgTable("sources", {
  hash: text("hash").primaryKey(),
  filename: text("filename").notNull(),
  bytes: integer("bytes").notNull(),
  contentType: text("content_type").notNull(),
  createdAt: stamp("created_at"),
});

export const songs = pgTable(
  "songs",
  {
    id: text("id").primaryKey(),
    // Optimistic concurrency only: a save must name the revision it edited.
    revision: integer("revision").notNull().default(1),
    visibility: visibility("visibility").notNull().default("members"),
    // Copied from the score for listing and sorting.
    title: text("title").notNull(),
    composer: text("composer").notNull().default(""),
    score: jsonb("score").$type<Score>().notNull(),
    assets: jsonb("assets").$type<AssetCheck[]>().notNull().default([]),
    decisions: jsonb("decisions").$type<Decision[]>(),
    sourceHash: text("source_hash").references(() => sources.hash),
    createdBy: text("created_by"),
    createdAt: stamp("created_at"),
    updatedBy: text("updated_by"),
    updatedAt: stamp("updated_at"),
  },
  (t) => [index("songs_source_hash").on(t.sourceHash)],
);

// One rehearsal take. Frames are Float32 values: a width (2, or 3 with split
// offsets) followed by [time, cents(, offset)] rows.
export const takes = pgTable(
  "takes",
  {
    id: serial("id").primaryKey(),
    singer: text("singer").notNull(),
    // No foreign key: a take keeps its own snapshot after the song is deleted.
    songId: text("song_id").notNull(),
    voice: text("voice").notNull(),
    clientId: text("client_id"),
    recorded: boolean("recorded").notNull(),
    seconds: integer("seconds").notNull(),
    accuracy: integer("accuracy"),
    playedAt: stamp("played_at"),
    snapshot: jsonb("snapshot").$type<NonNullable<Take["score"]>>(),
    segments: jsonb("segments").$type<Segment[]>().notNull(),
    frames: bytea("frames").notNull(),
  },
  (t) => [
    unique("takes_upload").on(t.singer, t.clientId),
    index("takes_recorded_by_singer")
      .on(t.singer, t.id.desc())
      // Keep the existing migration predicate qualified after the v1 conversion.
      .where(sql`"takes"."recorded"`),
    index("takes_song").on(t.songId),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: serial("id").primaryKey(),
    songId: text("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    anchor: jsonb("anchor").$type<CommentAnchor>().notNull(),
    body: text("body").notNull(),
    authorId: text("author_id").notNull(),
    authorName: text("author_name").notNull(),
    createdAt: stamp("created_at"),
    updatedAt: stamp("updated_at"),
    resolved: boolean("resolved").notNull().default(false),
  },
  (t) => [index("comments_song").on(t.songId, t.id)],
);

export const setlists = pgTable(
  "setlists",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    date: date("date", { mode: "string" }),
    notes: text("notes"),
    createdBy: text("created_by"),
    createdAt: stamp("created_at"),
    updatedAt: stamp("updated_at"),
  },
  (t) => [index("setlists_date").on(t.date)],
);

export const setlistSongs = pgTable(
  "setlist_songs",
  {
    setlistId: text("setlist_id")
      .notNull()
      .references(() => setlists.id, { onDelete: "cascade" }),
    songId: text("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    note: text("note"),
  },
  (t) => [primaryKey({ columns: [t.setlistId, t.position] }), index("setlist_songs_song").on(t.songId)],
);

// Hub identity is retained only in short-lived authentication state; library ownership stays hashed.
const authTime = (name: string) => timestamp(name, { withTimezone: true, mode: "date" }).notNull();

export const authSessions = pgTable(
  "auth_sessions",
  {
    digest: text("digest").primaryKey(),
    singer: text("singer").notNull(),
    canEdit: boolean("can_edit").notNull(),
    name: text("name").notNull(),
    issuer: text("issuer"),
    subject: text("subject"),
    sid: text("sid"),
    authStartedAt: authTime("auth_started_at"),
    issuedAt: authTime("issued_at"),
    expiresAt: authTime("expires_at"),
  },
  (t) => [
    index("auth_sessions_expiry").on(t.expiresAt),
    index("auth_sessions_subject").on(t.issuer, t.subject),
    index("auth_sessions_sid").on(t.issuer, t.sid),
  ],
);

export const authLoginUses = pgTable(
  "auth_login_uses",
  {
    digest: text("digest").primaryKey(),
    expiresAt: authTime("expires_at"),
  },
  (t) => [index("auth_login_uses_expiry").on(t.expiresAt)],
);

export const authLogoutEvents = pgTable(
  "auth_logout_events",
  {
    digest: text("digest").primaryKey(),
    issuer: text("issuer").notNull(),
    subject: text("subject"),
    sid: text("sid"),
    issuedAt: authTime("issued_at"),
    expiresAt: authTime("expires_at"),
  },
  (t) => [index("auth_logout_events_expiry").on(t.expiresAt), index("auth_logout_events_issuer").on(t.issuer)],
);
