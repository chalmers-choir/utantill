import { createHash } from "node:crypto";
import { filesystemStore } from "./filesystem";
import { s3Store } from "./s3";

// Archived source files. Keys are content addressed, so a put of an existing
// key stores the same bytes again.
export type BlobStore = {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
};

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const sourceKey = (hash: string) => `sources/${hash}.zip`;

const s3Required = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

// S3-compatible storage when it's configured (production), otherwise the local filesystem
// (development and tests). Half an S3 configuration is an error rather than a silent fallback,
// so a deployment never writes sources to a disk it doesn't back up.
export function createBlobStore(env: NodeJS.ProcessEnv = process.env): BlobStore {
  const set = s3Required.filter((name) => env[name]?.trim());
  if (set.length === 0) return filesystemStore(env.UTANTILL_BLOB_DIR || ".data/blobs");
  if (set.length < s3Required.length)
    throw new Error(`Set ${s3Required.join(", ")} together, or none of them to store sources on the filesystem`);
  return s3Store({
    endpoint: env.S3_ENDPOINT!.trim(),
    region: env.S3_REGION?.trim() || "garage",
    bucket: env.S3_BUCKET!.trim(),
    accessKeyId: env.S3_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!.trim(),
  });
}
