import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronRight, ListMusic, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import type { Setlist } from "@utantill/core/api";
import { cache, library, score } from "../../app/queries";
import { canEdit } from "../../app/auth";
import { Button } from "../../shared/ui/button";
import { Loading } from "../../shared/ui/Loading";
import { deleteSetlist, saveSetlist, setlist, setlists, type SetlistInput } from "./client";
import "./setlists.css";

const dateLabel = (date?: string) =>
  date ? new Date(date + "T12:00:00").toLocaleDateString(undefined, { dateStyle: "medium" }) : "";

function BackToSetlists() {
  return (
    <Link className="back row" to="/setlists">
      <ArrowLeft />
      Setlists
    </Link>
  );
}

export function Setlists() {
  const { data, error, refetch } = useQuery(setlists);
  if (!data && !error) return <Loading>Loading setlists…</Loading>;
  return (
    <main className="wrap catalog setlists">
      <div className="row heading">
        <h1>Setlists</h1>
        {canEdit() && (
          <Button asChild>
            <Link to="/setlists/$id" params={{ id: "new" }}>
              <Plus />
              <span>New setlist</span>
            </Link>
          </Button>
        )}
      </div>
      {error && (
        <div className="row problem" role="alert">
          {error.message}
          <Button variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      )}
      {data && (
        <section className="paper">
          {!data.length && <p>No setlists yet.</p>}
          {data.map((s, i) => (
            <Link key={s.id} to="/setlists/$id" params={{ id: s.id }} className="catalogRow">
              <div className={"book book" + (i % 4)}>
                <ListMusic size={18} />
              </div>
              <div className="songInfo">
                <b>{s.title}</b>
                <p>
                  {[dateLabel(s.date), s.songs.length + (s.songs.length === 1 ? " song" : " songs")]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <ChevronRight size={17} className="ml-auto" />
            </Link>
          ))}
        </section>
      )}
    </main>
  );
}

export function SetlistPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const fresh = id === "new";
  const { data, error } = useQuery({ ...setlist(id), enabled: !fresh });
  const [editing, setEditing] = useState(fresh);
  if (!fresh && !data)
    return error ? (
      <main className="wrap catalog">
        <BackToSetlists />
        <p role="alert">{error.message}</p>
      </main>
    ) : (
      <Loading>Loading setlist…</Loading>
    );
  return (
    <main className="wrap catalog setlists">
      <BackToSetlists />
      {editing && canEdit() ? (
        <SetlistEditor key={data?.id ?? "new"} initial={data} done={() => setEditing(false)} />
      ) : (
        data && <SetlistView list={data} edit={() => setEditing(true)} />
      )}
    </main>
  );
}

function SetlistView({ list, edit }: { list: Setlist; edit: () => void }) {
  // A setlist is rehearsed from top to bottom, so have the next song ready.
  useEffect(() => {
    for (const { songId } of list.songs) void cache.prefetchQuery(score(songId));
  }, [list.songs]);
  return (
    <>
      <div className="row heading">
        <div>
          <h1>{list.title}</h1>
          {list.date && <p>{dateLabel(list.date)}</p>}
        </div>
        {canEdit() && (
          <Button variant="outline" onClick={edit}>
            <Pencil />
            Edit
          </Button>
        )}
      </div>
      {list.notes && <p className="setlistNotes">{list.notes}</p>}
      <section className="paper">
        {!list.songs.length && <p>No songs in this setlist.</p>}
        {list.songs.map((s, i) => (
          <div key={i} className="catalogRow">
            <span className="setlistNumber">{i + 1}</span>
            <div className="songInfo">
              <b>{s.title}</b>
              {s.note && <p>{s.note}</p>}
            </div>
            <div className="actions">
              <Button asChild>
                <Link to="/rehearse/$id" params={{ id: s.songId }} aria-label={`Rehearse ${s.title}`}>
                  <Play size={16} />
                  <span>Rehearse</span>
                </Link>
              </Button>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

function SetlistEditor({ initial, done }: { initial?: Setlist; done: () => void }) {
  const navigate = useNavigate();
  const songs = useQuery(library).data ?? [];
  const titles = new Map(songs.map((s) => [s.id, s.title]));
  const [form, setForm] = useState<SetlistInput>(() => ({
    title: initial?.title ?? "",
    date: initial?.date ?? "",
    notes: initial?.notes ?? "",
    songs: initial?.songs.map(({ songId, note }) => ({ songId, note })) ?? [],
  }));
  const [names] = useState(() => new Map(initial?.songs.map((s) => [s.songId, s.title])));
  const set = (change: Partial<SetlistInput>) => setForm({ ...form, ...change });
  const setSongs = (list: SetlistInput["songs"]) => set({ songs: list });
  const move = (i: number, by: number) => {
    const list = [...form.songs];
    [list[i], list[i + by]] = [list[i + by], list[i]];
    setSongs(list);
  };
  const save = useMutation({
    mutationFn: () =>
      saveSetlist(
        {
          title: form.title.trim(),
          ...(form.date ? { date: form.date } : {}),
          ...(form.notes?.trim() ? { notes: form.notes.trim() } : {}),
          songs: form.songs.map(({ songId, note }) => ({ songId, ...(note?.trim() ? { note: note.trim() } : {}) })),
        },
        initial?.id,
      ),
    onSuccess: (saved) => {
      cache.setQueryData(setlist(saved.id).queryKey, saved);
      void cache.invalidateQueries({ queryKey: setlists.queryKey, exact: true });
      if (initial) done();
      else void navigate({ to: "/setlists/$id", params: { id: saved.id }, replace: true });
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteSetlist(initial!.id),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: setlists.queryKey });
      void navigate({ to: "/setlists" });
    },
  });
  const error = save.error ?? remove.error;
  return (
    <form
      className="setlistEditor"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h1>{initial ? "Edit setlist" : "New setlist"}</h1>
      <div className="paper setlistFields">
        <label>
          Title
          <input required maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label>
          Date
          <input type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
        <label className="wide">
          Notes
          <textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </label>
      </div>
      <section className="paper">
        {!form.songs.length && <p>Add songs from the library below.</p>}
        {form.songs.map((s, i) => (
          <div key={i} className="catalogRow">
            <span className="setlistNumber">{i + 1}</span>
            <div className="songInfo">
              <b>{titles.get(s.songId) ?? names.get(s.songId) ?? "Unknown song"}</b>
              <input
                aria-label="Note for this song"
                placeholder="Note (optional)"
                value={s.note ?? ""}
                onChange={(e) => setSongs(form.songs.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))}
              />
            </div>
            <div className="actions">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Move up"
                disabled={!i}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Move down"
                disabled={i === form.songs.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remove from setlist"
                onClick={() => setSongs(form.songs.filter((_, j) => j !== i))}
              >
                <X />
              </Button>
            </div>
          </div>
        ))}
        <div className="row addSong">
          <select
            aria-label="Add a song"
            value=""
            onChange={(e) => e.target.value && setSongs([...form.songs, { songId: e.target.value }])}
          >
            <option value="">Add a song…</option>
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>
      </section>
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      <div className="row setlistButtons">
        {initial && (
          <Button
            type="button"
            variant="outline"
            disabled={remove.isPending}
            onClick={() => window.confirm("Delete this setlist?") && remove.mutate()}
          >
            <Trash2 />
            Delete
          </Button>
        )}
        <div className="actions">
          <Button
            type="button"
            variant="outline"
            onClick={() => (initial ? done() : void navigate({ to: "/setlists" }))}
          >
            Cancel
          </Button>
          <Button disabled={save.isPending || !form.title.trim()}>{save.isPending ? "Saving…" : "Save"}</Button>
        </div>
      </div>
    </form>
  );
}
