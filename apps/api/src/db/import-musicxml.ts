import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { inArray } from "drizzle-orm";
import { zipSync } from "fflate";
import { z } from "zod";
import { inspectZip } from "../features/library/importer";
import { schema as songSchema } from "../features/library/routes";
import { songs } from "../features/library/storage";
import { connect } from "./connection";

const [folder, manifest, flag, ...extra] = process.argv.slice(2);
if (!folder || !manifest || (flag !== undefined && flag !== "--apply") || extra.length) {
  throw new Error("Usage: bun apps/api/src/db/import-musicxml.ts FOLDER MANIFEST.json [--apply]");
}

const files = z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/))
  .parse(JSON.parse(await readFile(manifest, "utf8")));
const hashes = Object.values(files);
if (!hashes.length || new Set(hashes).size !== hashes.length) {
  throw new Error("Expected a nonempty manifest with distinct SHA-256 hashes.");
}

// Finish all file and API validation before opening a database transaction.
const rows: (typeof songs.$inferInsert)[] = [];
for (const [file, hash] of Object.entries(files)) {
  if (basename(file) !== file || !/\.(musicxml|xml|mxl)$/i.test(file)) {
    throw new Error(`Invalid score filename: ${file}`);
  }
  const data = await readFile(join(folder, file));
  if (createHash("sha256").update(data).digest("hex") !== hash) {
    throw new Error(`File changed since review: ${file}`);
  }
  const zip = zipSync({ [file]: data });
  const score = await inspectZip(zip);
  score.id = "musicxml-" + hash;
  songSchema.parse(score);
  rows.push({ id: score.id, revision: 1, score, archive: Buffer.from(zip).toString("base64") });
}

const db = connect();
try {
  const ids = rows.map(row => row.id);
  const existing = await db.select({ id: songs.id }).from(songs).where(inArray(songs.id, ids));
  const seen = new Set(existing.map(row => row.id));
  const pending = rows.filter(row => !seen.has(row.id));
  console.log(`Validated ${rows.length}, already present ${seen.size}, pending ${pending.length}.`);
  if (flag === "--apply" && pending.length) {
    const inserted = await db.transaction(async tx => {
      let count = 0;
      for (let i = 0; i < pending.length; i += 10) {
        const added = await tx.insert(songs).values(pending.slice(i, i + 10))
          .onConflictDoNothing({ target: songs.id }).returning({ id: songs.id });
        count += added.length;
      }
      const saved = await tx.select({ id: songs.id }).from(songs).where(inArray(songs.id, ids));
      if (saved.length !== rows.length) throw new Error("Incomplete import, rolling back.");
      return count;
    });
    console.log(`Committed ${inserted} new songs.`);
  }
} finally {
  await db.$client.end();
}
