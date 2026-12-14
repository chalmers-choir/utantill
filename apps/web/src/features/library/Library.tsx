import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { Download, Music2, Pencil, Plus } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { Summary, PracticeLink } from "./SongInfo";
import { request } from "./client";
import { canEdit, singer } from "../../app/auth";

export function Library() {
  const [list, setList] = useState<Summary[]>();
  const [error, fail] = useState("");
  const [query, search] = useState("");
  useEffect(() => {
    request<Summary[]>("")
      .then(setList)
      .catch((err) => fail(err.message));
  }, []);
  const filtered = list?.filter((s) =>
    (s.title + " " + s.composer).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <main className="wrap catalog songLibrary">
      <div className="row heading">
        <h1>Song library</h1>
        {canEdit() && (
          <Button asChild>
            <Link to="/library/import" aria-label="Import song" title="Import song">
              <Plus />
              <span>Import song</span>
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
        {error ||
          (!filtered
            ? "Loading songs…"
            : !filtered.length
              ? "No songs found."
              : filtered.map((s, i) => (
                  <div key={s.id} className="catalogRow">
                    <div className={"book book" + (i % 4)}>
                      <Music2 />
                    </div>
                    <b className="songTitle">{s.title}</b>
                    <div className="actions">
                      {canEdit() && (
                        <Button variant="outline" asChild>
                          <Link to="/library/$id" params={{ id: s.id }} aria-label={`Edit ${s.title}`} title="Edit">
                            <Pencil />
                            <span>Edit</span>
                          </Link>
                        </Button>
                      )}
                      {singer && !canEdit() && s.assets.length > 0 && (
                        <Button variant="outline" asChild>
                          <a download aria-label={`Download original ZIP for ${s.title}`} title="Download original ZIP" href={"/api/songs/" + s.id + "/archive"}>
                            <Download /> <span>Original ZIP</span>
                          </a>
                        </Button>
                      )}
                      <PracticeLink song={s} />
                    </div>
                  </div>
                )))}
      </section>
    </main>
  );
}
