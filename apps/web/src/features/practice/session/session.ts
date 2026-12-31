import { cache } from "../../../app/queries";
import { withVoices, type Clip } from "../../../shared/audio/capture";
import { Practice, type Result } from "../audio/engine";
import { savePractice } from "../../../api/client";
import { singer } from "../../../app/auth";

export const practiceAccount = () => singer ?? "";
type Pending = { data: Result; clip?: Clip };
let saving = Promise.resolve();
let syncWarning = "";
// Avoid resending a rejected payload after every successful loop pass.
// A deliberate retry or a fresh page can try again after a server change.
const rejected = new Set<string>();
class RejectedScore extends Error {}

// String keys are pending uploads. Numeric keys remain the server ids used
// by review. Move the PCM locally in one transaction after acknowledgement.
function transaction<T>(account: string, run: (store: IDBObjectStore, result: (value: T) => void) => void) {
  return withVoices(
    account,
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction("voices", "readwrite");
        let result: T;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
        run(tx.objectStore("voices"), (value) => {
          result = value;
        });
      }),
  );
}
async function upload(data: Result) {
  if (data.take.recorded !== true) throw new RejectedScore();
  const frames = data.take.frames.map(([time, cents, offset]): [number, number] | [number, number, number] =>
    offset === undefined ? [time, cents] : [time, cents, offset],
  );
  const { response, data: saved } = await savePractice({
    path: { singer: practiceAccount() },
    body: { ...data, take: { ...data.take, frames, recorded: true } },
    signal: AbortSignal.timeout(20000),
  });
  if (response && [400, 413, 422].includes(response.status)) throw new RejectedScore();
  if (!response?.ok || !saved) throw Error("Save failed");
  if (!Number.isInteger(saved.id)) throw Error("Missing recording id");
  return saved.id;
}
async function sync(account: string) {
  const keys = await transaction<string[]>(account, (store, set) => {
    const request = store.getAllKeys(IDBKeyRange.lowerBound("pending:"));
    request.onsuccess = () => set(request.result as string[]);
  });
  let pending = keys.length;
  for (const key of rejected) if (!keys.includes(key)) rejected.delete(key);
  for (const key of keys) {
    if (rejected.has(key)) continue;
    const data = await transaction<Result | undefined>(account, (store, set) => {
      const request = store.get(key);
      request.onsuccess = () => set(request.result?.data);
    });
    if (!data) {
      pending--;
      continue;
    }
    try {
      const id = await upload(data);
      await transaction(account, (store) => {
        const request = store.get(key);
        request.onsuccess = () => {
          const item: Pending | undefined = request.result;
          if (item?.clip) store.put(item.clip, id);
          store.delete(key);
        };
      });
      pending--;
    } catch (error) {
      if (error instanceof RejectedScore) rejected.add(key);
      else if (!navigator.onLine) break;
    }
  }
  const previous = syncWarning;
  const messages = [];
  if (rejected.size) {
    const label = rejected.size === 1 ? "score" : "scores";
    messages.push(`The server rejected ${rejected.size} ${label}. Check the score and upload size.`);
  }
  if (pending > rejected.size)
    messages.push(`${pending - rejected.size} waiting to sync. We’ll retry when you reconnect.`);
  syncWarning = pending ? messages.join(" ") + " Unsynced data stays in this browser." : "";
  if (!practice.error || practice.error === previous) practice.error = syncWarning;
  if (keys.length || previous) void cache.invalidateQueries({ queryKey: ["scoring"] });
}

function enqueue(item?: Pending) {
  const account = singer;
  if (!account) return;
  // Stage immediately, even while a previous network request is pending.
  if (item) void cache.invalidateQueries({ queryKey: ["scoring"], refetchType: "none" });
  const staged = item
    ? transaction(account, (store) => store.put(item, "pending:" + item.data.take.clientId)).then(
        () => true,
        () => false,
      )
    : Promise.resolve(true);
  saving = saving
    .then(async () => {
      if (!(await staged) && item) {
        try {
          await upload(item.data);
          void cache.invalidateQueries({ queryKey: ["scoring"] });
          practice.error = "Score saved, but browser storage was unavailable for audio.";
        } catch {
          practice.error = "Recording could not be saved. Check browser storage and your connection.";
        }
        return;
      }
      await sync(account);
    })
    .catch(() => {
      practice.error = "Unable to open recording storage. Check this browser’s storage settings.";
    });
}

export const practice = new Practice((data, clip) => {
  data.take.clientId = crypto.randomUUID();
  enqueue({ data, clip });
});
export function resumeUploads() {
  if (!singer) return;
  enqueue();
  window.addEventListener("online", () => enqueue());
}
export const waitForSave = async () => {
  await saving;
  return syncWarning;
};

export async function retryUploads() {
  rejected.clear();
  enqueue();
  await saving;
}

// Keep score uploads queued even when the singer removes the local audio.
export async function clearSongAudio(song: string, ids: number[]) {
  if (!singer) throw Error("Sign in to manage recordings.");
  await transaction(singer, (store) => {
    for (const id of ids) store.delete(id);
    const request = store.openCursor(IDBKeyRange.lowerBound("pending:"));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const item: Pending = cursor.value;
      if (item.data.take.score?.id === song && item.clip) cursor.update({ data: item.data });
      cursor.continue();
    };
  });
}
