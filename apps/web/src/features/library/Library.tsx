import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { Music2, Pencil, Plus } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { Summary, SongInfo, PracticeLink } from "./SongInfo";
import { request } from "./client";
import { singer } from "../../app/auth";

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
    <main className="wrap catalog">
      <div className="row heading">
        <h1>Song library</h1>
        {singer && (
          <Button asChild>
            <Link to="/library/import">
              <Plus />
              Import song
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
                    <SongInfo song={s} />
                    <div className="actions">
                      {singer && (
                        <Button variant="outline" asChild>
                          <Link to="/library/$id" params={{ id: s.id }}>
                            <Pencil />
                            Edit
                          </Link>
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
