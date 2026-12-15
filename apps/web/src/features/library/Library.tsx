import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download, Music2, Pencil, Plus } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { SongInfo, PracticeLink } from "./SongInfo";
import { useQuery } from "@tanstack/react-query";
import { cache, library, score } from "../../app/queries";
import { Loading } from "../../shared/ui/Loading";
import { canEdit, singer } from "../../app/auth";

export function Library() {
  const { data: list, error } = useQuery(library);
  const [query, search] = useState("");
  if (!list)
    return error ? (
      <main className="wrap catalog problem">{error.message}</main>
    ) : (
      <Loading>Loading songs…</Loading>
    );
  const filtered = list?.filter((s) =>
    (s.title + " " + s.composer).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <main className="wrap catalog songLibrary">
      <div className="row heading">
        <h1>Song library</h1>
        {canEdit() && (
          <Button asChild>
            <Link to="/library/import" aria-label="Add song" title="Add song">
              <Plus />
              <span>Add song</span>
            </Link>
          </Button>
        )}
      </div>
      <div className="row searchLine">
        <p>{list && list.length + " " + (list.length === 1 ? "song" : "songs")}</p>
        <input
          aria-label="Search songs"
          placeholder="Search title or composer"
          value={query}
          onChange={(ev) => search(ev.target.value)}
        />
      </div>
      <section className="paper">
        {!filtered.length
          ? "No songs found."
          : filtered.map((s, i) => (
              <div
                key={s.id}
                className="catalogRow"
                onPointerEnter={() => void cache.prefetchQuery(score(s.id))}
                onFocus={() => void cache.prefetchQuery(score(s.id))}
              >
                <div className={"book book" + (i % 4)}>
                  <Music2 />
                </div>
                <SongInfo song={s} />
                <div className="actions">
                  {canEdit() && (
                    <Button variant="outline" asChild>
                      <Link
                        to="/library/$id"
                        params={{ id: s.id }}
                        aria-label={`Edit ${s.title}`}
                        title="Edit"
                      >
                        <Pencil />
                        <span>Edit</span>
                      </Link>
                    </Button>
                  )}
                  {singer && !canEdit() && s.assets.length > 0 && (
                    <Button variant="outline" asChild>
                      <a
                        download
                        aria-label={`Download original ZIP for ${s.title}`}
                        title="Download original ZIP"
                        href={"/api/songs/" + s.id + "/archive"}
                      >
                        <Download /> <span>Original ZIP</span>
                      </a>
                    </Button>
                  )}
                  <PracticeLink song={s} />
                </div>
              </div>
            ))}
      </section>
    </main>
  );
}
