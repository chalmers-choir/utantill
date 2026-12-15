import { QueryClient, queryOptions } from "@tanstack/react-query";
import type { Song } from "@utantill/core/music";
import type { Summary } from "../features/library/SongInfo";
import { request } from "../features/library/client";

export const cache = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      retry: false,
    },
  },
});
export const library = queryOptions({
  queryKey: ["library"],
  queryFn: ({ signal }) => request<Summary[]>("", { signal }),
});
export const score = (id: string) =>
  queryOptions({
    queryKey: ["score", id],
    queryFn: ({ signal }) => request<Song>("/" + encodeURIComponent(id), { signal }),
  });
export function rememberScore(song: Song) {
  const { queryKey } = score(song.id);
  void cache.cancelQueries({ queryKey });
  cache.setQueryData(queryKey, song);
  void cache.invalidateQueries({ queryKey: library.queryKey });
}
