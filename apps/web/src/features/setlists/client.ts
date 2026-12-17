import { queryOptions } from "@tanstack/react-query";
import type { Setlist } from "@utantill/core/api";
import { api } from "../../shared/api";

export type SetlistInput = {
  title: string;
  date?: string;
  notes?: string;
  songs: { songId: string; note?: string }[];
};

export const setlists = queryOptions({
  queryKey: ["setlists"],
  queryFn: ({ signal }) => api<Setlist[]>("/setlists", { signal }),
});
export const setlist = (id: string) =>
  queryOptions({
    queryKey: ["setlists", id],
    queryFn: ({ signal }) => api<Setlist>("/setlists/" + encodeURIComponent(id), { signal }),
  });

export const saveSetlist = (input: SetlistInput, id?: string) =>
  id
    ? api<Setlist>("/setlists/" + encodeURIComponent(id), { method: "PUT", body: input })
    : api<Setlist>("/setlists", { method: "POST", body: input });

export const deleteSetlist = (id: string) => api<void>("/setlists/" + encodeURIComponent(id), { method: "DELETE" });
