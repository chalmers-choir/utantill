import { QueryClient, queryOptions } from "@tanstack/react-query";
import type { SongRecord, SongSummary } from "@utantill/core/api";
import { unroll, type Performance } from "@utantill/core/score";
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
const environments = ["development", "test", "staging", "production"] as const;
export type Environment = (typeof environments)[number];

export function readEnvironment(value: unknown): Environment | null {
  return environments.find((environment) => environment === value) ?? null;
}

// Which deployment this is. The same image runs everywhere, so only the API knows.
export const environmentQuery = queryOptions({
  queryKey: ["environment"],
  queryFn: async ({ signal }): Promise<Environment | null> => {
    const response = await fetch("/api/health", { cache: "no-store", signal });
    if (!response.ok) throw Error("Utantill is unavailable");
    return readEnvironment((await response.json()).environment);
  },
  staleTime: Infinity,
});
export const library = queryOptions({
  queryKey: ["library"],
  queryFn: ({ signal }) => request<SongSummary[]>("", { signal }),
});
export const score = (id: string) =>
  queryOptions({
    queryKey: ["score", id],
    queryFn: ({ signal }) => request<SongRecord>("/" + encodeURIComponent(id), { signal }),
  });

// The played timeline, computed once per song revision.
const unrolled = new Map<string, Performance>();
export function performanceOf(record: SongRecord) {
  const key = record.id + "@" + record.revision;
  let played = unrolled.get(key);
  if (!played) {
    played = unroll(record.score, { id: record.id, revision: record.revision, assets: record.assets });
    unrolled.set(key, played);
    if (unrolled.size > 8) unrolled.delete(unrolled.keys().next().value!);
  }
  return played;
}
export const performanceQuery = (id: string) => queryOptions({ ...score(id), select: performanceOf });

export function rememberScore(record: SongRecord) {
  const { queryKey } = score(record.id);
  void cache.cancelQueries({ queryKey });
  cache.setQueryData(queryKey, record);
  void cache.invalidateQueries({ queryKey: library.queryKey });
}
