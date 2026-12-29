import type { ApplicationRuntime } from "@chalmers-choir/runtime";
import { applicationStorage, StorageError, type Storage } from "@chalmers-choir/storage";
import { fileStorage } from "@chalmers-choir/storage/files";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "../db/connection";
import { sources } from "../db/schema";
import { log } from "../log";

export const sourceStorage = (runtime: ApplicationRuntime, env: NodeJS.ProcessEnv) =>
  applicationStorage("utantill", env, { runtime, local: "required" });

export function sourceArchives(db: Database, objects: Storage) {
  const files = fileStorage(db, objects, { retentionDays: 90 });
  type Transaction = Parameters<typeof files.retire>[0];

  async function save<T>(filename: string, bytes: Uint8Array, attach: (tx: Transaction, hash: string) => Promise<T>) {
    const hash = createHash("sha256").update(bytes).digest("hex");
    // Archives are retained even after the last song is deleted. Sharing the same
    // source across imports therefore needs no reference count or retirement.
    const [known] = await db.select({ hash: sources.hash }).from(sources).where(eq(sources.hash, hash));
    if (known) return db.transaction((tx) => attach(tx, hash));

    const duplicate = new Error("Source was imported concurrently");
    try {
      return await files.save(bytes, "application/zip", async (tx, fileId) => {
        const [created] = await tx
          .insert(sources)
          .values({ hash, fileId, filename, bytes: bytes.length, contentType: "application/zip" })
          .onConflictDoNothing({ target: sources.hash })
          .returning({ hash: sources.hash });
        // Roll back promotion of the redundant file; shared cleanup will remove it.
        if (!created) throw duplicate;
        return attach(tx, hash);
      });
    } catch (error) {
      if (error !== duplicate) throw error;
      return db.transaction((tx) => attach(tx, hash));
    }
  }

  async function read(fileId: string) {
    try {
      return await files.read(fileId);
    } catch (error) {
      if (error instanceof StorageError && error.kind === "missing") return null;
      throw error;
    }
  }

  return { save, read, check: files.check, cleanup: files.cleanup, diagnostics: files.diagnostics };
}

export type SourceArchives = ReturnType<typeof sourceArchives>;

/** A best-effort startup pass. Failures leave eligible rows for a later retry. */
export async function cleanupSourceArchivesOnStartup(archives: Pick<SourceArchives, "cleanup">) {
  try {
    const result = await archives.cleanup();
    if (result.failed) log.error("source.cleanup_failed", result);
  } catch (err) {
    log.error("source.cleanup_failed", { err });
  }
}
