import { sql } from "drizzle-orm";
import type { Database } from "../db/connection";
import { sources } from "../db/schema";
import { sourceKey } from "./index";
import type { S3Settings } from "./s3";

export async function listKeys(settings: S3Settings) {
  const client = new Bun.S3Client(settings);
  const keys: string[] = [];
  let continuationToken: string | undefined;
  do {
    const page = await client.list({ prefix: "sources/", continuationToken });
    keys.push(...(page.contents ?? []).map((object) => object.key));
    continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
  } while (continuationToken);
  return keys;
}

// Compares the bucket with the database and measures what grows. Reads only.
export async function storageUsage(db: Database, keys: string[]) {
  const rows = await db
    .select({
      hash: sources.hash,
      bytes: sources.bytes,
      used: sql<boolean>`EXISTS (SELECT 1 FROM songs WHERE songs.source_hash = ${sources.hash})`,
    })
    .from(sources);
  const [takes] = await db.execute<{ count: number; bytes: number }>(
    sql`SELECT count(*)::int AS count, pg_total_relation_size('takes')::float8 AS bytes FROM takes`,
  );
  const tracked = new Set(rows.map((row) => sourceKey(row.hash)));
  const present = new Set(keys);
  return {
    sources: {
      count: rows.length,
      bytes: rows.reduce((total, row) => total + row.bytes, 0),
      unused: rows.filter((row) => !row.used).length,
    },
    takes: { count: takes.count, bytes: takes.bytes },
    untracked: keys.filter((key) => !tracked.has(key)),
    missing: [...tracked].filter((key) => !present.has(key)),
  };
}
