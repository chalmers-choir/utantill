import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Comment, CommentAnchor } from "@utantill/core/api";
import { singer } from "../../app/auth";
import { api } from "../../shared/api";

export const sameAnchor = (a: CommentAnchor, b: CommentAnchor) =>
  a.kind === b.kind &&
  (a.kind === "song" ||
    (a.kind === "measure" && b.kind === "measure" && a.measure === b.measure && a.voice === b.voice) ||
    (a.kind === "note" && b.kind === "note" && a.note === b.note && a.voice === b.voice));

// Comments on one song. Guests get none: the API requires sign-in.
export function useComments(songId: string) {
  const client = useQueryClient();
  const queryKey = ["comments", songId];
  const query = useQuery({
    queryKey,
    enabled: !!singer && !!songId,
    queryFn: ({ signal }) => api<Comment[]>(`/songs/${encodeURIComponent(songId)}/comments`, { signal }),
  });
  const edit = (change: (list: Comment[]) => Comment[]) =>
    client.setQueryData<Comment[]>(queryKey, (list) => change(list ?? []));
  const replace = (c: Comment) => edit((list) => list.map((x) => (x.id === c.id ? c : x)));
  const add = useMutation({
    mutationFn: (input: { anchor: CommentAnchor; body: string }) =>
      api<Comment>(`/songs/${encodeURIComponent(songId)}/comments`, { method: "POST", body: input }),
    onSuccess: (c) => edit((list) => [...list, c]),
  });
  const update = useMutation({
    mutationFn: ({ id, ...patch }: { id: number; body?: string; resolved?: boolean }) =>
      api<Comment>(`/comments/${id}`, { method: "PATCH", body: patch }),
    onSuccess: replace,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api<void>(`/comments/${id}`, { method: "DELETE" }).then(() => id),
    onSuccess: (id) => edit((list) => list.filter((x) => x.id !== id)),
  });
  return {
    comments: query.data ?? [],
    loading: query.isPending && query.fetchStatus !== "idle",
    error: query.error ?? add.error ?? update.error ?? remove.error,
    add,
    update,
    remove,
  };
}
