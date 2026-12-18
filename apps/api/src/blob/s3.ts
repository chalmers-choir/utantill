import type { BlobStore } from "./index";

export type S3Settings = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

// Private objects in Utantill's bucket on the CSK storage service. Reads go
// through the API, so the bucket needs no CORS and hands out no URLs.
export function s3Store(settings: S3Settings): BlobStore {
  const client = new Bun.S3Client(settings);
  return {
    async put(key, bytes, contentType) {
      await client.write(key, bytes, { type: contentType });
    },
    async get(key) {
      try {
        return await client.file(key).bytes();
      } catch (error) {
        if ((error as { code?: string }).code === "NoSuchKey") return null;
        throw error;
      }
    },
    async delete(key) {
      await client.delete(key);
    },
  };
}
