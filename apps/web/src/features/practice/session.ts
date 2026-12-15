import { cache } from "../../app/queries";
import { withVoices, type Clip } from "../../shared/audio/capture";
import { Practice, type Result } from "./engine";
import { singer } from "../../app/auth";

export const practiceUrl = () => "/api/practice/" + singer;
type Pending = { data: Result; clip?: Clip };
let saving = Promise.resolve();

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
  const response = await fetch(practiceUrl(), {
    method: "POST",
    body: JSON.stringify(data),
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error("Save failed");
  const { id } = await response.json();
  if (!Number.isInteger(id)) throw Error("Missing recording id");
  return id as number;
}
const pendingMessage =
  "Recording kept in this browser. Score sync will retry when you reconnect or reopen the app.";
async function sync(account: string) {
  const keys = await transaction<string[]>(account, (store, set) => {
    const request = store.getAllKeys(IDBKeyRange.lowerBound("pending:"));
    request.onsuccess = () => set(request.result as string[]);
  });
  let failed = false;
  for (const key of keys) {
    const data = await transaction<Result | undefined>(account, (store, set) => {
      const request = store.get(key);
      request.onsuccess = () => set(request.result?.data);
    });
    if (!data) continue;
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
    } catch {
      failed = true;
      if (!navigator.onLine) break;
    }
  }
  if (keys.length) void cache.invalidateQueries({ queryKey: ["scoring"] });
  if (failed) practice.error = pendingMessage;
  else if (practice.error === pendingMessage) practice.error = "";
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
  return practice.error === pendingMessage ? pendingMessage : "";
};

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
