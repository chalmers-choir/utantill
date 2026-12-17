import { del, get, put } from "@vercel/blob";
import type { BlobStore } from "./index";

// Private blobs: reads go through the API with the store token, never a public URL.
export function vercelStore(token: string): BlobStore {
  return {
    async put(key, bytes, contentType) {
      await put(key, Buffer.from(bytes), { access: "private", token, contentType, allowOverwrite: true, addRandomSuffix: false });
    },
    async get(key) {
      const result = await get(key, { access: "private", token, useCache: false });
      if (!result || result.statusCode !== 200) return null;
      return new Uint8Array(await new Response(result.stream).arrayBuffer());
    },
    async delete(key) {
      await del(key, { token });
    },
  };
}
