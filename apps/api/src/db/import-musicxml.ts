import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { scoreProblem } from "@utantill/core/score";
import { sourceArchives, sourceStorage } from "../blob";
import { runtimeSettings } from "../runtime";
import { importBundle } from "../features/library/import";
import { bundleUpload } from "../features/library/routes";
import { connect } from "./connection";
import { songs } from "./schema";

const args = process.argv.slice(2);
const option = args.find((a) => a.startsWith("--visibility="));
const visibility = z.enum(["public", "members", "editors"]).parse(option?.split("=")[1] ?? "members");
const [folder, manifest, flag, ...extra] = args.filter((a) => a !== option);
if (!folder || !manifest || (flag !== undefined && flag !== "--apply") || extra.length) {
  throw new Error(
    "Usage: bun apps/api/src/db/import-musicxml.ts FOLDER MANIFEST.json [--apply] [--visibility=public|members|editors]",
  );
}

const files = z
  .record(z.string(), z.string().regex(/^[a-f0-9]{64}$/))
  .parse(JSON.parse(await readFile(manifest, "utf8")));
const hashes = Object.values(files);
if (!hashes.length || new Set(hashes).size !== hashes.length) {
  throw new Error("Expected a nonempty manifest with distinct SHA-256 hashes.");
}

// Finish all file and score validation before writing anything.
type Pending = { song: typeof songs.$inferInsert; filename: string; bundle: Uint8Array };
const rows: Pending[] = [];
for (const [file, hash] of Object.entries(files)) {
  if (basename(file) !== file || !/\.(musicxml|xml|mxl)$/i.test(file)) {
    throw new Error(`Invalid score filename: ${file}`);
  }
  const data = await readFile(join(folder, file));
  if (createHash("sha256").update(data).digest("hex") !== hash) {
    throw new Error(`File changed since review: ${file}`);
  }
  const bundle = bundleUpload(file, data);
  const { score, assets, decisions } = await importBundle(bundle, {});
  const problem = scoreProblem(score);
  if (problem) throw new Error(`${file}: ${problem}`);
  // The id follows the reviewed file, so a rerun skips songs edited since.
  const song = {
    id: "musicxml-" + hash,
    title: score.title,
    composer: score.composer,
    visibility,
    score,
    assets,
    decisions,
    sourceHash: createHash("sha256").update(bundle).digest("hex"),
  };
  rows.push({ song, filename: file, bundle });
}

const db = connect();
try {
  const ids = rows.map((row) => row.song.id);
  const existing = await db.select({ id: songs.id }).from(songs).where(inArray(songs.id, ids));
  const seen = new Set(existing.map((row) => row.id));
  const pending = rows.filter((row) => !seen.has(row.song.id));
  console.log(`Validated ${rows.length}, already present ${seen.size}, pending ${pending.length}.`);
  if (flag === "--apply" && pending.length) {
    // Publish verified source archives first. The subsequent batch transaction
    // still inserts all pending songs together; an unused archive can be reused on retry.
    const archives = sourceArchives(db, sourceStorage(runtimeSettings(process.env), process.env));
    for (const { filename, bundle } of pending) await archives.save(filename, bundle, async () => {});
    const inserted = await db.transaction(async (tx) => {
      let count = 0;
      for (let i = 0; i < pending.length; i += 10) {
        const batch = pending.slice(i, i + 10);
        const added = await tx
          .insert(songs)
          .values(batch.map((row) => row.song))
          .onConflictDoNothing({ target: songs.id })
          .returning({ id: songs.id });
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
