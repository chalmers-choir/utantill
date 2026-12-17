import { createHash } from "node:crypto";
import { filesystemStore } from "./filesystem";
import { vercelStore } from "./vercel";

// Archived source files. Keys are content addressed, so a put of an existing
// key stores the same bytes again.
export type BlobStore = {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
};

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const sourceKey = (hash: string) => `sources/${hash}.zip`;

// Vercel Blob when a token is configured, otherwise the local filesystem.
export function createBlobStore(env: NodeJS.ProcessEnv = process.env): BlobStore {
  if (env.BLOB_READ_WRITE_TOKEN) return vercelStore(env.BLOB_READ_WRITE_TOKEN);
  return filesystemStore(env.UTANTILL_BLOB_DIR || ".data/blobs");
}
