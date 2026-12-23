import { WhatsNew } from "./WhatsNew";
import { Drafts } from "./Drafts";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { CircleHelp, Music2, Pencil, Play, Plus } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { SongSummary, Visibility } from "@utantill/core/api";
import { Button } from "../../shared/ui/button";
import { cache, library, score } from "../../app/queries";
import { Loading } from "../../shared/ui/Loading";
import { canEdit } from "../../app/auth";
import { setVisibility } from "./client";

export const visibilityLabels: Record<Visibility, string> = {
  public: "Public",
  members: "Members",
  editors: "Editors only",
};

function VisibilityControl({ song }: { song: SongSummary }) {
  const change = useMutation({
    mutationFn: (visibility: Visibility) => setVisibility(song.id, visibility),
    onSuccess: (_, visibility) => {
      cache.setQueryData<SongSummary[]>(library.queryKey, (list) =>
        list?.map((s) => (s.id === song.id ? { ...s, visibility } : s)),
      );
      void cache.invalidateQueries({ queryKey: score(song.id).queryKey });
    },
  });
  if (!canEdit())
    return song.visibility === "public" ? null : (
      <span className={"badge " + song.visibility}>{visibilityLabels[song.visibility]}</span>
    );
  return (
    <select
      className={"badge " + song.visibility}
      aria-label={`Who can see ${song.title}`}
      title={change.error?.message ?? "Who can see this song"}
      disabled={change.isPending}
      value={change.isPending ? change.variables : song.visibility}
      onChange={(e) => change.mutate(e.target.value as Visibility)}
    >
      {Object.entries(visibilityLabels).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

export function Library() {
  const { data: list, error, refetch } = useQuery(library);
  const [query, search] = useState("");
  if (!list && !error) return <Loading>Loading songs…</Loading>;
  const filtered = (list ?? []).filter((s) =>
    (s.title + " " + s.composer).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <main className="wrap catalog songLibrary">
      <div className="row heading">
        <h1>Song library</h1>
        {canEdit() && (
          <div className="actions">
            <Link to="/help/import" className="helpLink">
              <CircleHelp size={16} />
              Preparing scores for import
            </Link>
            <Button asChild>
              <Link to="/library/import" aria-label="Add song" title="Add song">
                <Plus />
                <span>Add song</span>
              </Link>
            </Button>
          </div>
        )}
      </div>
      <WhatsNew />
      {canEdit() && <Drafts />}
      {error && (
        <div className="row problem" role="alert">
          {error.message}
          <Button variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      )}
      {list && (
        <>
          <div className="row searchLine">
            <p role="status">
              {query.trim() ? filtered.length + " of " : ""}
              {list.length} {list.length === 1 ? "song" : "songs"}
            </p>
            <input
              type="search"
              aria-label="Search songs"
              placeholder="Search title or composer"
              value={query}
              onChange={(ev) => search(ev.target.value)}
            />
          </div>
          <section className="paper">
            {!filtered.length ? (
              query.trim() ? (
                <div className="row">
                  No matching songs.{" "}
                  <Button variant="outline" onClick={() => search("")}>
                    Clear search
                  </Button>
                </div>
              ) : (
                "The song library is empty."
              )
            ) : (
              filtered.map((s, i) => (
                <div
                  key={s.id}
                  className="catalogRow"
                  onPointerEnter={() => void cache.prefetchQuery(score(s.id))}
                  onFocus={() => void cache.prefetchQuery(score(s.id))}
                >
                  <div className={"book book" + (i % 4)}>
                    <Music2 />
                  </div>
                  <Link to="/rehearse/$id" params={{ id: s.id }} className="openSong">
                    <div className="songInfo">
                      <b>{s.title}</b>
                      <p>
                        {s.composer || "Unknown composer"} ·{" "}
                        {s.lines.length > 4 ? s.lines.length + " voices" : s.lines.join(", ")}
                      </p>
                    </div>
                  </Link>
                  <div className="actions">
                    <VisibilityControl song={s} />
                    {canEdit() && (
                      <Button variant="outline" asChild>
                        <Link to="/library/$id" params={{ id: s.id }} aria-label={`Edit ${s.title}`} title="Edit">
                          <Pencil />
                          <span>Edit</span>
                        </Link>
                      </Button>
                    )}
                    <Button asChild>
                      <Link
                        to="/rehearse/$id"
                        params={{ id: s.id }}
                        aria-label={`Rehearse ${s.title}`}
                        title="Rehearse"
                      >
                        <Play size={16} />
                        <span>Rehearse</span>
                      </Link>
                    </Button>
                  </div>
                </div>
              ))
            )}
          </section>
        </>
      )}
    </main>
  );
}
