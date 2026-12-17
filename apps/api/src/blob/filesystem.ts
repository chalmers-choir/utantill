import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { BlobStore } from "./index";

export function filesystemStore(root: string): BlobStore {
  const base = resolve(root);
  const file = (key: string) => {
    const path = resolve(join(base, key));
    if (!path.startsWith(base + "/")) throw new Error("Invalid blob key " + key);
    return path;
  };
  return {
    async put(key, bytes) {
      const path = file(key);
      await mkdir(dirname(path), { recursive: true });
      // Write then rename so a reader never sees a partial file.
      const temporary = `${path}.${crypto.randomUUID()}.tmp`;
      await writeFile(temporary, bytes);
      await rename(temporary, path);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(file(key)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(key) {
      await rm(file(key), { force: true });
    },
  };
}
