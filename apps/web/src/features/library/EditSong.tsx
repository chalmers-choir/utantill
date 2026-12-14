import { Checks } from "./Checks";
import { keyName, keys, notation, cMajor } from "@utantill/core/keySignature";
import { output } from "../../shared/audio/output";
import { useState, useEffect } from "react";
import { useParams } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Download, Volume2 } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { frequency, voiceNames, tuned, type Song, type VoiceNote } from "@utantill/core/music";
import { signed } from "@utantill/core/take";
import { Back, PracticeLink } from "./SongInfo";
import { request } from "./client";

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
    const indexes = s.tracks.map((track) => track.findIndex((n) => n.bar === b));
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
  const { spell } = notation(song.key ?? cMajor);
  const [part, index] = selection;
  const note = song.tracks[part]?.[index];
  const count = song.boundaries.length - 1;
  const chord = note
    ? song.tracks.flatMap((t) =>
        t.filter((n) => n.start <= note.start && n.start + n.duration > note.start + 1e-7),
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
          key: song!.key,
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
            <select
              value={keyName(song.key ?? cMajor)}
              onChange={(ev) => edit({ key: keys.find((k) => keyName(k) === ev.target.value)! })}
            >
              {["major", "minor"].map((mode) => (
                <optgroup label={mode === "major" ? "Major" : "Minor"} key={mode}>
                  {keys
                    .filter((k) => k.mode === mode)
                    .map((k) => (
                      <option key={keyName(k)} value={keyName(k)}>
                        {keyName(k)}
                        {k.fifths !== 0
                          ? " · " + Math.abs(k.fifths) + (k.fifths > 0 ? "♯" : "♭")
                          : ""}
                      </option>
                    ))}
                </optgroup>
              ))}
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
                                    (song.boundaries[bar + 1] - song.boundaries[bar]) +
                                  "%",
                                width:
                                  (100 * Math.min(n.duration, song.boundaries[bar + 1] - n.start)) /
                                    (song.boundaries[bar + 1] - song.boundaries[bar]) +
                                  "%",
                              }}
                            >
                              <b>{spell(n).name}</b> {n.cents !== 0 && <em>{signed(n.cents)}¢</em>}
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
              {adjusted.length} tuned {adjusted.length === 1 ? "note" : "notes"} in this song.
              Select a note to adjust its pitch.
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
                  Presets assume the chord root is at equal temperament. Only this note changes.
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
                    Bar {n.bar + 1} · {voiceNames(song)[i]} · {spell(n).name} · {signed(n.cents)}¢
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
