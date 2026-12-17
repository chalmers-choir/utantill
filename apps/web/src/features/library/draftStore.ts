import type { AssetCheck } from "@utantill/core/music";
import type { Decision, ImportOverrides } from "@utantill/core/api";
import type { At, Score } from "@utantill/core/score";
import { singer } from "../../app/auth";

// The song an edit started from: a stored song, an import preview (id "") or a blank score.
export type Base = { id: string; revision: number; score: Score; assets: AssetCheck[]; decisions?: Decision[] };
export type Selection = At & { voice: string };
// A written score being edited, with the original import file and overrides.
export type Draft = { score: Score; base: Base; file?: File; overrides?: ImportOverrides; selection: Selection };
type Summary = { id: string; title: string; updated: number; version: string; revision?: number };
export type Recovery = Draft & { summary: Summary };

// Keep the directory small. Listing drafts never reads the score or source ZIP.
async function openDrafts() {
  if (!singer) throw Error("Sign in to access drafts.");
  return new Promise<IDBDatabase>((resolve, reject) => {
    // Version 2 stores written scores. Older expanded drafts are discarded.
    const request = indexedDB.open("utantill-drafts-" + singer, 2);
    request.onupgradeneeded = () => {
      for (const name of Array.from(request.result.objectStoreNames)) request.result.deleteObjectStore(name);
      request.result.createObjectStore("directory");
      request.result.createObjectStore("scores");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction, set: (value: T) => void) => void,
) {
  const db = await openDrafts();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["directory", "scores"], mode);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? Error("Draft changed in another tab."));
      run(tx, (value) => {
        result = value;
      });
    });
  } finally {
    db.close();
  }
}

export function listDrafts() {
  return transaction<Summary[]>("readonly", (tx, set) => {
    const request = tx.objectStore("directory").getAll();
    request.onsuccess = () => set(request.result.sort((a, b) => b.updated - a.updated));
  });
}

export function readDraft(id: string) {
  return transaction<Recovery | undefined>("readonly", (tx, set) => {
    const request = tx.objectStore("scores").get(id);
    request.onsuccess = () => set(request.result);
  });
}

// Check and write in the same transaction so two tabs cannot silently
// overwrite or delete each other's recovered work.
export function changeDraft(id: string, version?: string, draft?: Draft) {
  return transaction<string | undefined>("readwrite", (tx, set) => {
    const directory = tx.objectStore("directory");
    const scores = tx.objectStore("scores");
    const current = directory.get(id);
    current.onsuccess = () => {
      if (current.result?.version !== version) return tx.abort();
      if (!draft) {
        directory.delete(id);
        scores.delete(id);
        return set(undefined);
      }
      const summary: Summary = {
        id,
        title: draft.score.title.trim() || "Untitled",
        updated: Date.now(),
        version: crypto.randomUUID(),
        revision: draft.base.id ? draft.base.revision : undefined,
      };
      directory.put(summary, id);
      scores.put({ ...draft, summary }, id);
      set(summary.version);
    };
  });
}
