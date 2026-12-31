import type { ImportOverrides, ImportResult, SongRecord, SongSummary, Visibility } from "@utantill/core/api";
import { scoreSchema, type Score } from "@utantill/core/score";
import * as sdk from "../../api/client";
import type { Score as WireScore } from "../../api/generated/types.gen";
import { api, errorMessage } from "../../shared/api";

export class SongRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function songRequest<T>(request: Promise<{ data?: T; error?: unknown; response?: Response }>): Promise<T> {
  const result = await request;
  if (result.response?.ok && result.data) return result.data;
  const status = result.response?.status ?? 0;
  throw new SongRequestError(
    status,
    errorMessage(
      result.error,
      status === 413
        ? "The file or score exceeds this server’s upload limit."
        : "Unable to load song data. Check your connection.",
    ),
  );
}

// The shared score schema supplies musical defaults that are optional on the wire.
const withScore = <T extends { score: WireScore }>(record: T) => ({
  ...record,
  score: scoreSchema.parse(record.score),
});

export const listSongs = (signal?: AbortSignal): Promise<SongSummary[]> => songRequest(sdk.listSongs({ signal }));
export const getSong = (id: string, signal?: AbortSignal): Promise<SongRecord> =>
  songRequest(sdk.getSong({ path: { id }, signal })).then(withScore);
export const setVisibility = (id: string, visibility: Visibility) =>
  api(sdk.setSongVisibility({ path: { id }, body: { visibility } }));

export const saveSong = (id: string, revision: number, score: Score): Promise<SongRecord> =>
  songRequest(sdk.updateSong({ path: { id }, body: { revision, score } })).then(withScore);
export const createSong = (score: Score, visibility?: Visibility): Promise<SongRecord> =>
  songRequest(sdk.createSong({ body: { score, visibility } })).then(withScore);

// Preview returns the interpreted score; save stores the source with `draft`
// (an edited score) or the imported score.
export function importSong(file: File, mode: "preview", overrides?: ImportOverrides): Promise<ImportResult>;
export function importSong(file: File, mode: "save", overrides?: ImportOverrides, draft?: Score): Promise<SongRecord>;
export async function importSong(file: File, mode: "preview" | "save", overrides?: ImportOverrides, draft?: Score) {
  const result = await songRequest(
    sdk.importSong({
      body: {
        file,
        mode,
        ...(overrides && Object.keys(overrides).length && { overrides: JSON.stringify(overrides) }),
        ...(draft && { draft: JSON.stringify(draft) }),
      },
    }),
  );
  if ((mode === "save") !== "id" in result) throw Error("Unexpected song import response.");
  return withScore(result);
}
