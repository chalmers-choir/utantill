import { queryOptions } from "@tanstack/react-query";
import {
  createSetlist,
  deleteSetlist as removeSetlist,
  getSetlist,
  listSetlists,
  updateSetlist,
} from "../../api/client";
import { api } from "../../shared/api";

export type SetlistInput = {
  title: string;
  date?: string;
  notes?: string;
  songs: { songId: string; note?: string }[];
};

export const setlists = queryOptions({
  queryKey: ["setlists"],
  queryFn: ({ signal }) => api(listSetlists({ signal })),
});
export const setlist = (id: string) =>
  queryOptions({
    queryKey: ["setlists", id],
    queryFn: ({ signal }) => api(getSetlist({ path: { id }, signal })),
  });

export const saveSetlist = (input: SetlistInput, id?: string) =>
  id ? api(updateSetlist({ path: { id }, body: input })) : api(createSetlist({ body: input }));

export const deleteSetlist = (id: string) => api(removeSetlist({ path: { id } }));
