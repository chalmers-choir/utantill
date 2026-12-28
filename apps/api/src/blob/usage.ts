import type { Storage } from "@chalmers-choir/storage";
import { storedFiles } from "@chalmers-choir/storage/files";
import { sql } from "drizzle-orm";
import type { Database } from "../db/connection";
import { sources } from "../db/schema";

export async function listKeys(objects: Storage) {
  const keys: string[] = [];
  let continuationToken: string | undefined;
  do {
    const page = await objects.list("files/", 1000, continuationToken);
    keys.push(...page.keys);
    continuationToken = page.next;
  } while (continuationToken);
  return keys;
}

// Compares the bucket with the database and measures what grows. Reads only.
export async function storageUsage(db: Database, keys: string[]) {
  const rows = await db
    .select({
      fileId: sources.fileId,
      bytes: sources.bytes,
      used: sql<boolean>`EXISTS (SELECT 1 FROM songs WHERE songs.source_hash = ${sources.hash})`,
    })
    .from(sources);
  const [takes] = await db.execute<{ count: number; bytes: number }>(
    sql`SELECT count(*)::int AS count, pg_total_relation_size('takes')::float8 AS bytes FROM takes`,
  );
  const tracked = new Set((await db.select({ id: storedFiles.id }).from(storedFiles)).map(({ id }) => "files/" + id));
  const present = new Set(keys);
  return {
    sources: {
      count: rows.length,
      bytes: rows.reduce((total, row) => total + row.bytes, 0),
      unused: rows.filter((row) => !row.used).length,
    },
    takes: { count: takes.count, bytes: takes.bytes },
    untracked: keys.filter((key) => !tracked.has(key)),
    missing: rows.map(({ fileId }) => "files/" + fileId).filter((key) => !present.has(key)),
  };
}
