import { migrate } from "drizzle-orm/postgres-js/migrator";
import { demo } from "@utantill/core/music";
import { fromLegacy } from "@utantill/core/score";
import type { Database } from "./connection";
import { songs } from "./schema";

// Applies the drizzle-kit migrations, then seeds the example song into an
// empty library. A library whose example was removed stays as it is.
export async function setUp(db: Database, migrationsFolder: string) {
  await migrate(db, { migrationsFolder });
  const [existing] = await db.select({ id: songs.id }).from(songs).limit(1);
  if (existing) return;
  const score = fromLegacy(demo);
  await db
    .insert(songs)
    .values({
      id: demo.id,
      visibility: "public",
      title: score.title,
      composer: score.composer,
      score,
      assets: demo.assets,
    })
    .onConflictDoNothing();
}
