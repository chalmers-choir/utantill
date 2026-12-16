import { pgTable, serial, text, integer, timestamp, jsonb } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Database } from "../../db/connection";
import type { Take } from "@utantill/core/take";

type StoredTake = Omit<Take, "frames"> & { frames: [number, number][] };
export const sessions = pgTable("practice_sessions", {
  id: serial().primaryKey(),
  singer: text().notNull(),
  part: text().notNull(),
  seconds: integer().notNull(),
  accuracy: integer(),
  take: jsonb().$type<StoredTake>(),
  played: timestamp({ withTimezone: true, mode: "string" }).defaultNow().notNull(),
});
export async function initializePractice(db: Database) {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS practice_sessions (
  id serial PRIMARY KEY, singer text NOT NULL, part text NOT NULL, seconds integer NOT NULL,
  accuracy integer, played timestamptz NOT NULL DEFAULT now())`);

  await db.execute(sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS take jsonb`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS practice_recorded_by_singer
    ON practice_sessions (singer, id DESC) WHERE take->'recorded' = 'true'::jsonb`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS practice_upload
    ON practice_sessions (singer, (take->>'clientId')) WHERE take ? 'clientId'`);
}
