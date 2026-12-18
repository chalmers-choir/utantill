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

const s3Names = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

// The CSK storage service when S3 is configured, otherwise the local filesystem.
export function createBlobStore(env: NodeJS.ProcessEnv = process.env): BlobStore {
  const missing = s3Names.filter((name) => !env[name]);
  if (missing.length < s3Names.length) {
    // Falling back to disk would lose sources when the container is replaced.
    if (missing.length) throw new Error(`Set ${missing.join(", ")} to store sources in S3`);
    return s3Store({
      endpoint: env.S3_ENDPOINT!,
      region: env.S3_REGION || "garage",
      bucket: env.S3_BUCKET!,
      accessKeyId: env.S3_ACCESS_KEY_ID!,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
    });
  }
  return filesystemStore(env.UTANTILL_BLOB_DIR || ".data/blobs");
}
