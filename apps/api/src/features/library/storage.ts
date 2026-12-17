import { sql } from "drizzle-orm";
import { pgTable, text, jsonb, integer } from "drizzle-orm/pg-core";
import { demo, type Song } from "@utantill/core/music";
import type { Database } from "../../db/connection";
export const songs = pgTable("songs", {
  id: text().primaryKey(),
  revision: integer().notNull(),
  score: jsonb().$type<Song>().notNull(),
  archive: text(),
});
export async function initializeSongs(db: Database) {
  await db.execute(
    sql`CREATE TABLE IF NOT EXISTS songs (id text PRIMARY KEY,revision integer NOT NULL,score jsonb NOT NULL,archive text)`,
  );
  // Seed an empty library only. Migrations must respect removal of the example.
  const [existing] = await db.select({ id: songs.id }).from(songs).limit(1);
  if (!existing)
    await db.insert(songs).values({ id: demo.id, revision: 1, score: demo }).onConflictDoNothing();
}
