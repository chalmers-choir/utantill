import { and, eq, sql } from "drizzle-orm";
import { pgTable, text, jsonb, integer } from "drizzle-orm/pg-core";
import { demo, type Song } from "@utantill/core/music";
import { archivedKey } from "./importer";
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
  // Older imports have the original ZIP but no key in their normalized score.
  const missingKey = sql`(${songs.score}->'key') IS NULL`;
  const missing = await db.select({ id: songs.id }).from(songs).where(missingKey);
  for (const { id } of missing) {
    const [row] = await db.select({ archive: songs.archive }).from(songs).where(eq(songs.id, id));
    let key = demo.key;
    if (row?.archive) {
      try {
        key = archivedKey(Buffer.from(row.archive, "base64"));
      } catch {
        console.warn("Could not restore key for", id);
      }
    }
    await db
      .update(songs)
      .set({ score: sql`jsonb_set(${songs.score},'{key}',${JSON.stringify(key)}::jsonb)` })
      .where(and(eq(songs.id, id), missingKey));
  }
}
