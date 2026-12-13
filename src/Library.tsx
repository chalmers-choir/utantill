import {keyName,keys,notation,cMajor} from "./keySignature";
import { output } from "./output";
import { useState, useEffect } from "react";
import { Link, useParams, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  Info,
  Music2,
  Pencil,
  Plus,
  Play,
  TriangleAlert,
  Upload,
  Volume2,
} from "lucide-react";
import { Button } from "./components/ui/button";
import {
  frequency,
  voiceNames,
  tuned,
  type Song,
  type VoiceNote,
} from "./music";
import { signed } from "./take";
import "./library.css";

export async function request<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const token = sessionStorage.utantillToken;
  const res = await fetch("/api/songs" + path, {
    ...options,
    headers: {
      ...options?.headers,
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
  });
  if (res.status === 401) {
    const value = window.prompt(
      "Enter the library admin token to make changes.",
    );
    if (value) {
      sessionStorage.utantillToken = value;
      return request(path, options);
    }
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body)
    throw Error(
      body?.message || "Unable to load song data. Check your connection.",
    );
  return body;
}
function Back() {
  return (
    <Link className="back" to="/library">
      <ArrowLeft />
      Song library
    </Link>
  );
}
type Summary = Omit<Song, "tracks">;
function SongInfo({ song: s }: { song: Summary }) {
  return (
    <div className="songInfo">
      <b>{s.title}</b>
      <p>
        {s.composer || "Unknown composer"} · {s.voicing ?? "SATB"} ·{" "}
        {keyName(s.key??cMajor)} · {s.meter.join("/")} · {s.boundaries.length - 1} measures · {s.bpm} BPM
      </p>
    </div>
  );
}
function PracticeLink({ song }: { song: Song | Summary }) {
  return (
    <Button asChild>
      <Link to="/" search={{ song: song.id }}>
        <Play size={16} />
        Practice
      </Link>
    </Button>
  );
}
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
    (s.title + " " + s.composer)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <main className="wrap catalog">
      <div className="row heading">
        <h1>Song library</h1>
        <Button asChild>
          <Link to="/library/import">
            <Plus />
            Import song
          </Link>
        </Button>
      </div>
      <div className="row searchLine">
        <p>
          {list && list.length + " " + (list.length === 1 ? "song" : "songs")}
        </p>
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
                      <Button variant="outline" asChild>
                        <Link to="/library/$id" params={{ id: s.id }}>
                          <Pencil />
                          Edit
                        </Link>
                      </Button>
                      <PracticeLink song={s} />
                    </div>
                  </div>
                )))}
      </section>
    </main>
  );
}
function Checks({ song }: { song: Song }) {
  return (
    <div className="checks">
      {song.assets.map((a) => (
        <div key={a.file} className={"check " + a.status}>
          {a.status === "mismatch" ? (
            <TriangleAlert />
          ) : a.status === "matched" || a.status === "score" ? (
            <CheckCircle2 />
          ) : (
            <Info />
          )}
          <div>
            <b>{a.file}</b>
            <p>{a.detail}</p>
          </div>
          <span>
            {
              {
                matched: "Match",
                partial: "Partial check",
                unchecked: "Unverified",
                mismatch: "Mismatch",
                score: "Score",
              }[a.status]
            }
          </span>
        </div>
      ))}
    </div>
  );
}
export function ImportSong() {
  const [file, pick] = useState<File>();
  const [song, setSong] = useState<Song>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [ack, confirm] = useState(false);
  const navigate = useNavigate();
  async function upload(f: File, mode: "preview" | "save") {
    if (busy) return;
    if (mode === "preview") {
      pick(f);
      setSong(undefined);
      confirm(false);
    }
    fail("");
    if (!f.name.toLowerCase().endsWith(".zip") || f.size > 64 * 1024 * 1024) {
      fail("Choose a ZIP file up to 64 MB.");
      return;
    }
    const body = new FormData();
    body.append("file", f);
    body.append("mode", mode);
    wait(true);
    try {
      const data = await request<Song>("/import", { method: "POST", body });
      if (mode === "save")
        await navigate({ to: "/library/$id", params: { id: data.id } });
      else setSong(data);
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  const blocked = song?.assets.some((a) => a.status === "mismatch");
  const uncertain = song?.assets.some((a) =>
    ["partial", "unchecked"].includes(a.status),
  );
  return (
    <main className="wrap catalog importing">
      <Back />
      <h1>Import song</h1>
      <section className="paper">
        <label
          className="drop"
          onDragOver={(ev) => ev.preventDefault()}
          onDrop={(ev) => {
            ev.preventDefault();
            const f = ev.dataTransfer.files[0];
            if (f) void upload(f, "preview");
          }}
        >
          <input
            type="file"
            aria-label="Choose ZIP"
            accept=".zip,application/zip"
            disabled={busy}
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              if (f) void upload(f, "preview");
              ev.target.value = "";
            }}
          />
          <FileArchive size={34} />
          <strong>
            {busy
              ? "Processing…"
              : (file?.name ?? "Drop a ZIP here or choose a file")}
          </strong>
          <span>One MusicXML score · 64 MB maximum</span>
        </label>
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
        {song && (
          <>
            <SongInfo song={song} />
            <Checks song={song} />
            {blocked ? (
              <p className="problem">
                Replace or remove mismatched files and choose the ZIP again.
              </p>
            ) : (
              uncertain && (
                <label className="ack">
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(ev) => confirm(ev.target.checked)}
                  />
                  I’ve reviewed the files that couldn’t be fully matched.
                </label>
              )
            )}
            <Button
              disabled={busy || blocked || (!!uncertain && !ack)}
              onClick={() => file && upload(file, "save")}
            >
              <Upload />
              Import to library
            </Button>
          </>
        )}
      </section>
      <section className="instructions">
        <h2>Preparing your score</h2>
        <p>
          Export one .musicxml, .xml or .mxl with four SATB or TTBB vocal lines.
          Use a fixed meter and tempo. Simple repeats and first and second
          endings are expanded.
        </p>
        <p>
          Everything else is optional. MIDI is checked against pitches and
          timing. Audio is checked for length and PDFs for title metadata. The
          original ZIP is kept for download. Practice uses the score’s
          synthesized voices.
        </p>
        <a href="/example-choir.zip" download>
          <Download size={16} />
          Download example ZIP
        </a>
      </section>
    </main>
  );
}

const intervals = [
  ["Major third", -14],
  ["Minor third", 16],
  ["Perfect fifth", 2],
  ["Harmonic seventh", -31],
] as const;
function playNotes(ctx: AudioContext, notes: VoiceNote[]) {
  void ctx.resume();
  const start = ctx.currentTime + 0.02;
  for (const n of notes) {
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = frequency(tuned(n));
    gain.gain
      .setValueAtTime(0, start)
      .linearRampToValueAtTime(0.12, start + 0.02)
      .exponentialRampToValueAtTime(0.001, start + 1.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 1.65);
  }
}
export function EditSong() {
  const { id } = useParams({ strict: false });
  const [song, change] = useState<Song>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [dirty, mark] = useState(false);
  const [saved, savedAt] = useState(false);
  const [bar, measure] = useState(0);
  const [selection, select] = useState([0, 0]);

  useEffect(() => {
    let cancelled = false;
    request<Song>("/" + id)
      .then((s) => {
        if (!cancelled) {
          change(s);
          selectFirst(s, 0);
        }
      })
      .catch((err) => fail(err.message));
    return () => {
      cancelled = true;
    };
  }, [id]);
  function selectFirst(s: Song, b: number) {
    measure(b);
    const indexes = s.tracks.map((track) =>
      track.findIndex((n) => n.bar === b),
    );
    const i = indexes.findIndex((index) => index >= 0);
    select([i, indexes[i]]);
  }
  if (!song)
    return (
      <main className="wrap catalog">
        <Back />
        {error || "Loading score…"}
      </main>
    );
  const {spell}=notation(song.key??cMajor)
  const [part, index] = selection;
  const note = song.tracks[part]?.[index];
  const count = song.boundaries.length - 1;
  const chord = note
    ? song.tracks.flatMap((t) =>
        t.filter(
          (n) =>
            n.start <= note.start && n.start + n.duration > note.start + 1e-7,
        ),
      )
    : [];
  function edit(patch: Partial<Song>) {
    change({ ...song!, ...patch });
    mark(true);
    savedAt(false);
  }
  function tune(cents: number) {
    if (!Number.isFinite(cents)) return;
    edit({
      tracks: song!.tracks.map((t, i) =>
        i !== part
          ? t
          : t.map((n, j) =>
              j === index
                ? {
                    ...n,
                    cents: Math.max(-100, Math.min(100, Math.round(cents))),
                  }
                : n,
            ),
      ),
    });
  }
  async function save() {
    wait(true);
    fail("");
    try {
      const { title, composer, bpm, revision, tracks } = song!;
      const result = await request<Song>("/" + id, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          composer,
          bpm,
          revision,
          key:song!.key,
          offsets: tracks.map((t) => t.map((n) => n.cents)),
        }),
      });
      change(result);
      mark(false);
      savedAt(true);
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  const adjusted = song.tracks.flat().filter((n) => n.cents !== 0);
  return (
    <main className="wrap catalog editor">
      <Back />
      <div className="row heading">
        <h1>Edit song</h1>
        <div className="actions">
          {saved && <span role="status">Saved</span>}
          {!dirty && <PracticeLink song={song} />}
          <Button
            variant={dirty ? "default" : "outline"}
            disabled={
              !dirty ||
              busy ||
              !song.title.trim() ||
              !Number.isInteger(song.bpm) ||
              song.bpm < 40 ||
              song.bpm > 160
            }
            onClick={save}
          >
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      <fieldset disabled={busy}>
        <div className="metaFields">
          <label>
            Title
            <input
              value={song.title}
              maxLength={300}
              onChange={(ev) => edit({ title: ev.target.value })}
            />
          </label>
          <label>
            Composer
            <input
              value={song.composer}
              maxLength={300}
              onChange={(ev) => edit({ composer: ev.target.value })}
            />
          </label>
          <label>
            Key signature
            <select value={keyName(song.key??cMajor)} onChange={ev=>edit({key:keys.find(k=>keyName(k)===ev.target.value)!})}>
              {["major","minor"].map(mode=><optgroup label={mode==="major"?"Major":"Minor"} key={mode}>
              {keys.filter(k=>k.mode===mode).map(k=><option key={keyName(k)} value={keyName(k)}>{keyName(k)}{k.fifths!==0?" · "+Math.abs(k.fifths)+(k.fifths>0?"♯":"♭"):""}</option>)}
              </optgroup>)}
            </select>
          </label>
          <label>
            Tempo (BPM)
            <input
              type="number"
              min="40"
              max="160"
              value={song.bpm || ""}
              onChange={(ev) => edit({ bpm: +ev.target.value })}
            />
          </label>
        </div>
        {(!Number.isInteger(song.bpm) || song.bpm < 40 || song.bpm > 160) && (
          <p className="problem">Use a whole tempo from 40 to 160 BPM.</p>
        )}
        <div className="editLayout">
          <section className="paper scoreEdit">
            <div className="row">
              <h2>Note tuning</h2>
              <div className="actions">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Previous measure"
                  disabled={!bar}
                  onClick={() => selectFirst(song, bar - 1)}
                >
                  <ChevronLeft />
                </Button>
                <select
                  aria-label="Measure"
                  value={bar}
                  onChange={(ev) => selectFirst(song, +ev.target.value)}
                >
                  {song.boundaries.slice(0, -1).map((_, i) => (
                    <option key={i} value={i}>
                      Bar {i + 1} of {count}
                    </option>
                  ))}
                </select>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Next measure"
                  disabled={bar === count - 1}
                  onClick={() => selectFirst(song, bar + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </div>
            <div className="matrix">
              <div
                style={{
                  minWidth: Math.max(
                    320,
                    84 +
                      Math.max(
                        90,
                        56 /
                          Math.min(
                            1,
                            ...song.tracks
                              .flat()
                              .filter((n) => n.bar === bar)
                              .map((n) => n.duration),
                          ),
                      ) *
                        (song.boundaries[bar + 1] - song.boundaries[bar]),
                  ),
                }}
              >
                {song.tracks.map((t, i) => (
                  <div key={i} className="voiceRow">
                    <b>{voiceNames(song)[i]}</b>
                    <div>
                      {t.map(
                        (n, j) =>
                          n.bar === bar && (
                            <button
                              key={j}
                              aria-pressed={i === part && j === index}
                              onClick={() => select([i, j])}
                              style={{
                                left:
                                  (100 * (n.start - song.boundaries[bar])) /
                                    (song.boundaries[bar + 1] -
                                      song.boundaries[bar]) +
                                  "%",
                                width:
                                  (100 *
                                    Math.min(
                                      n.duration,
                                      song.boundaries[bar + 1] - n.start,
                                    )) /
                                    (song.boundaries[bar + 1] -
                                      song.boundaries[bar]) +
                                  "%",
                              }}
                            >
                              <b>{spell(n).name}</b>{" "}
                              {n.cents !== 0 && <em>{signed(n.cents)}¢</em>}
                              <small>{n.word || "♪"}</small>
                            </button>
                          ),
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <p>
              {adjusted.length} tuned {adjusted.length === 1 ? "note" : "notes"}{" "}
              in this song. Select a note to adjust its pitch.
            </p>
          </section>
          <section className="paper inspector">
            {note ? (
              <>
                <h2>
                  {voiceNames(song)[part]} · {spell(note).name}
                </h2>
                <p>
                  Bar {bar + 1} · {frequency(tuned(note)).toFixed(2)} Hz
                </p>
                <div className="row">
                  <label htmlFor="cents">Offset in cents</label>
                  <input
                    id="cents"
                    type="number"
                    key={part + "-" + index}
                    min="-100"
                    max="100"
                    value={note.cents}
                    onChange={(ev) => {
                      if (ev.target.value !== "") tune(+ev.target.value);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter") ev.currentTarget.blur();
                    }}
                  />
                </div>
                <input
                  aria-label="Pitch offset"
                  type="range"
                  min="-100"
                  max="100"
                  value={note.cents}
                  onChange={(ev) => tune(+ev.target.value)}
                  style={{ backgroundSize: (note.cents + 100) / 2 + "% 100%" }}
                />
                <button className="accent" onClick={() => tune(0)}>
                  Reset to equal temperament
                </button>
                <div className="presets">
                  {intervals.map(([label, value]) => (
                    <button key={label} onClick={() => tune(value)}>
                      {label} <b>{signed(value)}¢</b>
                    </button>
                  ))}
                </div>
                <p>
                  Presets assume the chord root is at equal temperament. Only
                  this note changes.
                </p>
                <div className="actions">
                  {[false, true].map((all) => (
                    <Button
                      key={String(all)}
                      variant="outline"
                      onClick={() => playNotes(output(), all ? chord : [note])}
                    >
                      <Volume2 />
                      {all ? "Chord" : "Note"}
                    </Button>
                  ))}
                </div>
              </>
            ) : (
              <p>No notes begin in this measure.</p>
            )}
          </section>
        </div>
      </fieldset>
      {adjusted.length > 0 && (
        <details className="instructions">
          <summary>Tuning changes ({adjusted.length})</summary>
          {song.tracks.map((track, i) =>
            track.map(
              (n, j) =>
                n.cents !== 0 && (
                  <button
                    key={i + "-" + j}
                    onClick={() => {
                      measure(n.bar);
                      select([i, j]);
                    }}
                  >
                    Bar {n.bar + 1} · {voiceNames(song)[i]} · {spell(n).name} ·{" "}
                    {signed(n.cents)}¢
                  </button>
                ),
            ),
          )}
        </details>
      )}
      {song.assets.length > 0 && (
        <details className="instructions">
          <summary>Source files and import checks</summary>
          <Checks song={song} />
          <a download href={"/api/songs/" + song.id + "/archive"}>
            <Download size={16} />
            Original ZIP
          </a>
        </details>
      )}
    </main>
  );
}
