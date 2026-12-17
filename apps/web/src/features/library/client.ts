import type { ImportOverrides, ImportResult, SongRecord, Visibility } from "@utantill/core/api";
import type { Score } from "@utantill/core/score";
import { api } from "../../shared/api";

export class SongRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch("/api/songs" + path, options);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body)
    throw new SongRequestError(
      res.status,
      body?.message ||
        (res.status === 413
          ? "The file or score exceeds this server’s upload limit."
          : "Unable to load song data. Check your connection."),
    );
  return body;
}

// Read side and library settings.
export const setVisibility = (id: string, visibility: Visibility) =>
  api<unknown>("/songs/" + encodeURIComponent(id), { method: "PATCH", body: { visibility } });

// ---------------------------------------------------------------- editor side
// Saving, creating and importing. Each resolves to the stored SongRecord.

export const saveSong = (id: string, revision: number, score: Score) =>
  request<SongRecord>("/" + encodeURIComponent(id), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision, score }),
  });

export const createSong = (score: Score, visibility?: Visibility) =>
  request<SongRecord>("", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ score, visibility }),
  });

// Preview returns the interpreted score; save stores the source with `draft`
// (an edited score) or the imported score.
export function importSong(file: File, mode: "preview", overrides?: ImportOverrides): Promise<ImportResult>;
export function importSong(file: File, mode: "save", overrides?: ImportOverrides, draft?: Score): Promise<SongRecord>;
export function importSong(file: File, mode: "preview" | "save", overrides?: ImportOverrides, draft?: Score) {
  const body = new FormData();
  body.append("file", file);
  body.append("mode", mode);
  if (overrides && Object.keys(overrides).length) body.append("overrides", JSON.stringify(overrides));
  if (draft) body.append("draft", JSON.stringify(draft));
  return request<ImportResult | SongRecord>("/import", { method: "POST", body });
}
