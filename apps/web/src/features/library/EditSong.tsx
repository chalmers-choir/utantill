import { useQuery } from "@tanstack/react-query";
import { cache, library, rememberScore, score } from "../../app/queries";
import { Loading } from "../../shared/ui/Loading";
import { Dialog } from "radix-ui";
import { Lyrics } from "./Lyrics";
import { Voices } from "./Voices";
import { clefFor, scoreProblem, underlay } from "@utantill/core/edit";
import { bottom } from "../practice/Symbols";
import { Staff } from "./Staff";
import { TempoEditor } from "./TempoEditor";
import { Practice } from "../practice/engine";
import "./editor.css";

import { Checks } from "./Checks";
import { keyAt, keyName, keys, notation, signs, writtenPitch } from "@utantill/core/keySignature";
import { output } from "../../shared/audio/output";
import { type ClipboardEvent, useState, useEffect, useRef } from "react";
import { useParams, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Volume2,
  Undo2,
  Redo2,
  Play,
  Square,
  Plus,
  Scissors,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { Button } from "../../shared/ui/button";
import {
  barAt,
  noteIndex,
  noteName,
  frequency,
  voiceNames,
  tuned,
  type Song,
  type VoiceNote,
} from "@utantill/core/music";
import { signed } from "@utantill/core/take";
import { barContext, hasRepeats, linkRepeats } from "@utantill/core/passes";
import type { Plan } from "@utantill/core/changeset";
import { Back, PracticeLink } from "./SongInfo";
import { request, SongRequestError } from "./client";
import type { Recovery } from "./draftStore";
import { useDraft } from "./useDraft";

const intervals = [
  ["Major third", -14],
  ["Minor third", 16],
  ["Perfect fifth", 2],
  ["Harmonic seventh", -31],
] as const;
function playNotes(ctx: AudioContext, notes: VoiceNote[]) {
  void ctx.resume();
  const start = ctx.currentTime + 0.02;
  for (const n of notes.flatMap((note) => [
    note,
    ...(note.extra ?? []).map((p) => ({ ...note, ...p, cents: 0 })),
  ])) {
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
  const { data: song, error } = useQuery(score(id!));
  if (!song)
    return error ? (
      <main className="wrap catalog">
        <Back />
        {error.message}
      </main>
    ) : (
      <Loading>Loading score…</Loading>
    );
  return <Editor key={id} initial={song} />;
}

type Snapshot = { song: Song; part: number; beat: number };
const durations = [4, 2, 1, 0.5, 0.25];
const labels = ["Whole", "Half", "Quarter", "Eighth", "Sixteenth"];

export function Editor({ initial, file, recovered }: { initial: Song; file?: File; recovered?: Recovery }) {
  const [base, setBase] = useState(initial);
  const [state, set] = useState<Snapshot>({ song: initial, part: recovered?.part ?? 0, beat: recovered?.beat ?? 0 });
  const { song, part, beat } = state;
  const undo = useRef<Snapshot[]>([]),
    redo = useRef<Snapshot[]>([]);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [playing, show] = useState<number>();
  const [entry, setEntry] = useState(1);
  const [solo, setSolo] = useState(true);
  const [hidden, hide] = useState<number[]>([]);
  const [numbers, showNumbers] = useState(true);
  const [tuning, showTuning] = useState(true);
  const [editing, inline] = useState(false);
  const [metadata, details] = useState(false);
  const [linked, link] = useState(true);
  const [plan, setPlan] = useState<Plan>();
  const planFile = useRef<HTMLInputElement>(null);
  const lyric = useRef<HTMLInputElement>(null);
  const player = useRef<Practice>(undefined);
  const navigate = useNavigate();
  const dirty = !!recovered || song !== base;
  const draft = !initial.id;
  const [conflict, setConflict] = useState(false);
  const backup = useDraft({ ...state, file }, dirty, recovered);
  useEffect(() => {
    if (dirty || busy || editing || playing !== undefined || initial.revision <= base.revision) return;
    undo.current = [];
    redo.current = [];
    setConflict(false);
    setBase(initial);
    set({ song: initial, part: 0, beat: 0 });
  }, [initial, base, dirty, busy, editing, playing]);
  useBlocker({
    disabled: !dirty && !busy,
    enableBeforeUnload: busy || (dirty && backup.status !== "saved"),
    shouldBlockFn: () => busy || (backup.status !== "saved" && !window.confirm("Leave without a current local backup? Your latest edits may be lost.")),
  });
  const names = voiceNames(song);
  const track = song.tracks[part];
  const index = noteIndex(track, beat);
  const note = track[index]?.start === beat ? track[index] : undefined;
  const sustained = track[index]?.start < beat ? track[index] : undefined;
  const bar = barAt(song, beat);
  const count = song.boundaries.length - 1;
  useEffect(() => hide([]), [names.length]);
  const parts = names.map((_, i) => i).filter((i) => i === part || !hidden.includes(i));
  const currentKey = keyAt(song, bar);
  const repeats = hasRepeats(song);
  const context = barContext(song, bar);
  const symbol = note && notation(currentKey).spell(note);
  const valid =
    song.title.trim() &&
    Number.isInteger(song.bpm) &&
    song.bpm >= 40 &&
    song.bpm <= 160 &&
    names.every((n) => n.trim()) &&
    new Set(names.map((n) => n.trim())).size === names.length;
  function stop() {
    player.current?.stop();
    player.current?.master?.disconnect();
    player.current = undefined;
    show(undefined);
  }
  useEffect(
    () => () => {
      player.current?.stop();
      player.current?.master?.disconnect();
      player.current = undefined;
    },
    [],
  );
  function preview() {
    if (player.current) return stop();
    if (!valid) return;
    const e = new Practice(() => {});
    player.current = e;
    e.load({ ...song, id: "editor-preview" });
    e.select(part);
    if (solo) e.levels = e.parts.map((_, i) => Number(i === part));
    e.seek(beat);
    e.play();
    function draw() {
      if (player.current !== e) return;
      e.tick();
      if (!e.running) {
        fail(e.error);
        stop();
        return;
      }
      show(e.position);
      requestAnimationFrame(draw);
    }
    draw();
  }
  function go(t: number, p = part) {
    stop();
    fail("");
    set((old) => ({ ...old, beat: t, part: p }));
  }
  function edit(patch: Partial<Song>, t = beat, p = part) {
    if (busy) return;
    stop();
    const next = { ...song, ...patch };
    const issue = patch.tracks && scoreProblem(next);
    if (issue) {
      fail(issue);
      return;
    }
    fail("");
    undo.current = [...undo.current.slice(-99), state];
    redo.current = [];
    set({ song: next, beat: t, part: p });
  }
  function history(back: boolean) {
    if (busy) return;
    const previous = (back ? undo : redo).current.pop();
    if (!previous) return;
    stop();
    fail("");
    (back ? redo : undo).current.push(state);
    set(previous);
  }
  function replace(notes: VoiceNote[], t = beat) {
    const lines = (next: VoiceNote[]) => song.tracks.map((line, i) => (i === part ? next : line));
    // Repeated bars share their notes. Each pass keeps its own lyrics.
    const copied = linked && repeats ? linkRepeats(song, track, notes) : notes;
    if (copied !== notes && scoreProblem({ ...song, tracks: lines(copied) })) {
      edit({ tracks: lines(notes) }, t);
      if (!scoreProblem({ ...song, tracks: lines(notes) }))
        fail("Changed this pass only. The same notes do not fit the other passes of this bar.");
      return;
    }
    edit({ tracks: lines(copied) }, t);
  }
  async function openPlan(input: File) {
    try {
      // Load the plan schema and its validator only when a plan is opened.
      const { planSchema } = await import("@utantill/core/changeset");
      const parsed = planSchema.safeParse(JSON.parse(await input.text()));
      if (!parsed.success) throw Error("This file is not a Utantill plan. Create one with utantill plan.");
      const next = parsed.data;
      if (next.song !== song.id) throw Error(`This plan is for “${next.title}”.`);
      if (next.baseRevision !== base.revision)
        throw Error(
          `This plan was made from v${next.baseRevision}, but the song is at v${base.revision}. Dump the song and plan again.`,
        );
      if (dirty) throw Error("Save or undo your edits before opening a plan.");
      const problem = scoreProblem({ ...song, tracks: next.tracks });
      if (next.tracks.length !== song.tracks.length || problem)
        throw Error(problem || "The plan has a different number of voices.");
      edit({ tracks: next.tracks });
      setPlan(next);
    } catch (err) {
      fail(err instanceof SyntaxError ? "This file is not valid JSON." : (err as Error).message);
    }
  }
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const words = underlay(e.clipboardData.getData("text"));
    if (words.length < 2) return;
    e.preventDefault();
    if (words.length > track.length - index) {
      fail("The pasted lyrics run past the end of this voice.");
      return;
    }
    replace(
      track.map((n, i) => (words[i - index] ? { ...n, word: words[i - index] } : n)),
      track[index + words.length - 1].start,
    );
  }
  function patch(changes: Partial<VoiceNote>, t = beat) {
    if (!note) return;
    const next = track.slice();
    next[index] = { ...note, ...changes };
    replace(next, t);
  }
  function move(direction: number) {
    const n = track[index + (direction > 0 && !note ? 0 : direction)];
    if (direction > 0 && note && note.start + note.duration < (n?.start ?? song.boundaries.at(-1)!) - 1e-6)
      go(note.start + note.duration);
    else if (n) go(n.start);
  }
  function shiftPitch(delta: number) {
    if (!note) return;
    const midi = note.midi + delta;
    if (midi < 12 || midi > 119) return;
    const name = noteName(midi);
    const line = Number(name.at(-1)) * 7 + "CDEFGAB".indexOf(name[0]);
    patch({ name, line, midi, explicit: false });
  }
  function enterLetter(letter: string) {
    const degree = "CDEFGAB".indexOf(letter.toUpperCase());
    const reference = symbol?.line ?? track[index - 1]?.line ?? bottom[clefFor(song, part)] + 3;
    const line = Math.round((reference - degree) / 7) * 7 + degree;
    const pitch = writtenPitch(line, notation(currentKey).alterations[degree]);
    if (note) patch({ ...pitch, explicit: false });
    else if (!sustained) insert(pitch);
  }
  function split() {
    if (!note) return;
    const duration = note.duration / 2,
      start = beat + duration;
    const next = track.slice();
    next.splice(
      index,
      1,
      { ...note, duration },
      { ...note, duration, start, bar: barAt(song, start), word: "" },
    );
    replace(next, start);
  }
  function insert(input?: ReturnType<typeof writtenPitch>) {
    const next = track.slice();
    const duration = Math.min(
      entry,
      song.boundaries[bar + 1] - beat,
      (track[index]?.start ?? Infinity) - beat,
    );
    const ref = track[index - 1] ?? track[index];
    const pitch = ref
      ? { name: ref.name, line: ref.line, midi: ref.midi }
      : writtenPitch([28, 28, 21, 21][clefFor(song, part)], 0);
    next.splice(index, 0, { ...(input ?? pitch), word: "", start: beat, bar, duration, cents: 0 });
    const end = beat + duration;
    replace(next, input && end < song.boundaries.at(-1)! ? end : beat);
  }
  async function save() {
    if (busy || !valid) return;
    stop();
    wait(true);
    fail("");
    const { title, composer, key, bpm, tracks, backing, tempos, voices, clefs } = song;
    const body = JSON.stringify({
      title,
      composer,
      key,
      keyChanges: song.keyChanges ?? [],
      bpm,
      tracks,
      backing: backing ?? null,
      tempos: tempos ?? null,
      voices: voices ?? null,
      clefs: clefs ?? null,
      revision: base.revision,
    });
    try {
      let saved: Song;
      if (draft) {
        const form = new FormData();
        if (file) {
          form.append("file", file);
          form.append("mode", "save");
          form.append("draft", body);
        }
        saved = file
          ? await request<Song>("/import", { method: "POST", body: form })
          : await request<Song>("/new", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...song, bars: count }),
            });
      } else {
        saved = await request<Song>("/" + encodeURIComponent(song.id), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
        });
      }
      rememberScore(saved);
      setConflict(false);
      setPlan(undefined);
      if (draft || recovered) {
        try {
          await backup.clear();
        } catch {
          window.alert("Saved to the library. Check for an older local draft before resuming it.");
        }
        await navigate({
          to: "/library/$id",
          params: { id: saved.id },
          ignoreBlocker: true,
          replace: true,
        });
      } else {
        setBase(saved);
        set({ ...state, song: saved });
      }
    } catch (err) {
      if (err instanceof SongRequestError && err.status === 409) {
        setConflict(true);
        void cache.invalidateQueries({ queryKey: score(song.id).queryKey });
        void cache.invalidateQueries({ queryKey: library.queryKey });
      } else fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (busy || metadata) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (e.target instanceof HTMLInputElement && e.target.type === "number") {
          e.target.blur();
          requestAnimationFrame(() => document.getElementById("saveScore")?.click());
        } else if (dirty || draft) void save();
        return;
      }
      if ((e.target as HTMLElement).closest("input,select,textarea")) return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        history(!e.shiftKey);
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === " " && !(e.target as HTMLElement).closest("button")) preview();
      else if (e.key === "ArrowLeft") move(-1);
      else if (e.key === "ArrowRight") move(1);
      else if (e.key === "ArrowUp") shiftPitch(e.shiftKey ? 12 : 1);
      else if (e.key === "ArrowDown") shiftPitch(e.shiftKey ? -12 : -1);
      else if (e.key === "Delete" && note) replace(track.filter((n) => n !== note));
      else if (/^[a-g]$/i.test(e.key)) enterLetter(e.key);
      else if (e.key.toLowerCase() === "l" && note) {
        stop();
        inline(true);
      } else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <main className="wrap catalog editor">
      <div className="row heading">
        <div className="actions">
          <Back />
          <h1>{song.title || "Untitled"}</h1>
          <Dialog.Root open={metadata} onOpenChange={details}>
            <Dialog.Trigger asChild>
              <Button disabled={busy} variant="outline">
                Song details
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="overlay" />
              <Dialog.Content
                className="dialog popup catalog editor songDetails"
                aria-describedby={undefined}
              >
                <Dialog.Title>Song details</Dialog.Title>
                <div className="metaFields">
                  <label>
                    Title
                    <input
                      value={song.title}
                      maxLength={300}
                      onChange={(e) => edit({ title: e.target.value })}
                    />
                  </label>
                  <label>
                    Composer
                    <input
                      value={song.composer}
                      maxLength={300}
                      onChange={(e) => edit({ composer: e.target.value })}
                    />
                  </label>
                  <label>
                    Key signature
                    <select
                      value={keyName(song.key)}
                      onChange={(e) => edit({ key: keys.find((k) => keyName(k) === e.target.value)! })}
                    >
                      {keys.map((k) => (
                        <option key={keyName(k)}>{keyName(k)}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Base BPM
                    <input
                      type="number"
                      min="40"
                      max="160"
                      value={song.bpm || ""}
                      onChange={(e) => edit({ bpm: +e.target.value })}
                    />
                  </label>
                </div>

                <Dialog.Close asChild>
                  <Button>Done</Button>
                </Dialog.Close>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
        <div className="actions">
          <small role="status">
            {dirty
              ? backup.status === "saved" ? "Draft saved on this device" : "Unsaved changes"
              : draft
                ? "Only you can see this draft"
                : "Saved · v" + base.revision}
          </small>
          <Button
            variant="ghost"
            size="icon"
            disabled={busy || !undo.current.length}
            aria-label="Undo"
            onClick={() => history(true)}
          >
            <Undo2 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={busy || !redo.current.length}
            aria-label="Redo"
            onClick={() => history(false)}
          >
            <Redo2 />
          </Button>
          {!draft && !dirty && <PracticeLink song={song} part={part} />}
          {!draft && (
            <>
              <input
                ref={planFile}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = "";
                  if (chosen) void openPlan(chosen);
                }}
              />
              <Button
                variant="outline"
                disabled={busy}
                title="Apply corrections planned with the utantill CLI. Review them, then save."
                onClick={() => planFile.current?.click()}
              >
                Open plan
              </Button>
            </>
          )}
          <Button id="saveScore" disabled={busy || !valid || (!draft && !dirty)} onClick={save}>
            {busy ? "Saving…" : draft ? "Add to library" : "Save changes"}
          </Button>
        </div>
      </div>
      {backup.status === "failed" && dirty && (
        <p className="problem" role="alert">Local backup failed. Check storage or another open tab. Keep this page open until you save.</p>
      )}
      {backup.status === "failed" && !dirty && (
        <p role="alert">Check the library for an older local draft. It could not be removed.</p>
      )}
      {conflict && dirty && (
        <div className="row problem" role="alert">
          <span>A newer version exists. Your changes to v{base.revision} are still here. Compare them before reapplying edits.</span>
          <Button asChild variant="outline">
            <a href={"/library/" + encodeURIComponent(song.id)} target="_blank" rel="noopener noreferrer">Open latest in new tab</a>
          </Button>
        </div>
      )}
      {plan && (
        <section className="planReview" aria-label="Opened plan">
          <div className="row">
            <strong>
              Plan applied · {plan.diff.length} changed {plan.diff.length === 1 ? "line" : "lines"}
            </strong>
            <span>Check each bar and play it, then save. Undo removes the plan.</span>
            <span className="spacer" />
            <Button variant="ghost" onClick={() => setPlan(undefined)}>
              Hide
            </Button>
          </div>
          <ol>
            {plan.changes.map((c, i) => (
              <li key={i}>
                <b>{c.target}</b> · {c.why}
              </li>
            ))}
          </ol>
          <div className="toolLine">
            {plan.diff.map((d, i) => (
              <button
                key={i}
                aria-pressed={part === d.part && bar === d.bar}
                onClick={() => go(song.boundaries[d.bar], d.part)}
              >
                {d.voice} · bar {d.bar + 1}
                {d.verse > 1 ? " · verse " + d.verse : ""}
              </button>
            ))}
          </div>
        </section>
      )}
      <fieldset disabled={busy}>
        {(!valid || error) && (
          <p className="problem" role="alert">
            {error || "Enter a title, unique voice names and a whole tempo of 40–160 BPM."}
          </p>
        )}
        <div className="workbench">
          <div className="manuscript">
            <div className="toolLine toolbar">
              <button
                aria-pressed={parts.length === names.length}
                onClick={() => hide(parts.length === names.length ? parts.filter((i) => i !== part) : [])}
              >
                All voices
              </button>
              {names.map((name, i) => (
                <button
                  key={i}
                  aria-pressed={parts.includes(i)}
                  disabled={parts.length === 1 && i === part}
                  onClick={() => {
                    const visible = parts.includes(i);
                    const next = visible ? parts.filter((p) => p !== i) : [...parts, i];
                    hide(names.map((_, j) => j).filter((j) => !next.includes(j)));
                    if (i === part) go(beat, next[0]);
                  }}
                >
                  {name || "Voice " + (i + 1)}
                </button>
              ))}
              <span className="spacer" />
              <button aria-pressed={numbers} onClick={() => showNumbers(!numbers)}>
                Bar numbers
              </button>
              {repeats && (
                <button
                  aria-pressed={linked}
                  title="Copy note edits to every pass through a repeated bar. Each verse keeps its own lyrics."
                  onClick={() => link(!linked)}
                >
                  Link repeats
                </button>
              )}
              <button aria-pressed={tuning} onClick={() => showTuning(!tuning)}>
                Tuning ¢
              </button>

              <button
                aria-pressed={solo}
                onClick={() => {
                  stop();
                  setSolo(!solo);
                }}
              >
                Solo
              </button>
              <button disabled={!valid} onClick={preview}>
                {playing === undefined ? (
                  <>
                    <Play />
                    Play
                  </>
                ) : (
                  <>
                    <Square />
                    Stop
                  </>
                )}
              </button>
            </div>
            <div className="toolLine palette">
              {durations.map((d, i) => (
                <button
                  key={d}
                  title={labels[i]}
                  aria-label={labels[i] + " note"}
                  disabled={!!sustained}
                  aria-pressed={(note?.duration ?? entry) === d}
                  onClick={() => {
                    if (note) patch({ duration: d });
                    else setEntry(d);
                  }}
                >
                  <span>{String.fromCodePoint([0xe1d2, 0xe1d3, 0xe1d5, 0xe1d7, 0xe1d9][i])}</span>
                </button>
              ))}
              <button
                disabled={!note || !durations.some((d) => d === note.duration || d * 1.5 === note.duration)}
                title="Toggle dot"
                onClick={() =>
                  note &&
                  patch({
                    duration: durations.includes(note.duration) ? note.duration * 1.5 : note.duration / 1.5,
                  })
                }
              >
                ●
              </button>
              <i />
              {signs.map((sign, i) => (
                <button
                  key={i}
                  disabled={!symbol}
                  aria-pressed={symbol?.alter === i - 2}
                  onClick={() => symbol && patch({ ...writtenPitch(symbol.line, i - 2), explicit: true })}
                >
                  {sign || "♮"}
                </button>
              ))}
              <i />
              <button disabled={!note} onClick={split}>
                <Scissors />
                Split
              </button>
              {note ? (
                <button onClick={() => replace(track.filter((n) => n !== note))}>Rest</button>
              ) : sustained ? (
                <button onClick={() => go(sustained.start)}>Select held note</button>
              ) : (
                <button onClick={() => insert()}>
                  <Plus />
                  Note
                </button>
              )}
            </div>
            <Staff
              song={song}
              part={part}
              beat={beat}
              playing={playing}
              select={go}
              parts={parts}
              numbers={numbers}
              tuning={tuning}
              editing={editing}
              close={() => inline(false)}
              paste={paste}
              write={(word) => patch({ word })}
              advance={(direction, hyphen) => {
                const next = track[index + direction];
                if (hyphen && note) patch({ word: note.word.replace(/-$/, "") + "-" }, next?.start);
                else if (next) go(next.start);
              }}
            />
            <div className="toolLine statusLine">
              <button aria-label="Previous note" disabled={!index} onClick={() => move(-1)}>
                <ChevronLeft />
              </button>
              <strong>
                Bar {bar + 1}
                {context && " · " + context} · ♩ {+(beat - song.boundaries[bar] + 1).toFixed(3)}
              </strong>
              <button
                aria-label="Next note"
                disabled={
                  note ? note.start + note.duration >= song.boundaries.at(-1)! : index >= track.length
                }
                onClick={() => move(1)}
              >
                <ChevronRight />
              </button>
              <span>
                A–G pitch &nbsp; ← → notes &nbsp; ↑ ↓ semitone &nbsp; Shift ↑ ↓ octave &nbsp; L lyrics
              </span>
            </div>
            <div className="lower">
              <Lyrics
                song={song}
                part={part}
                beat={beat}
                index={index}
                lyric={lyric}
                replace={replace}
                patch={patch}
                paste={paste}
                go={go}
              />
              <TempoEditor
                key={beat + "-" + song.bpm + "-" + JSON.stringify(song.tempos)}
                song={song}
                beat={beat}
                apply={(tempos) => edit({ tempos })}
                select={go}
              />
            </div>
          </div>
          <aside>
            <section>
              <h2>
                {names[part]} · {note ? "Note" : sustained ? "Held note" : "Rest"}{" "}
                <small>{note && frequency(tuned(note)).toFixed(2) + " Hz"}</small>
              </h2>
              <div className="toolLine">
                <label>
                  Start ♩
                  <input
                    key={part + "-" + beat}
                    type="number"
                    step=".25"
                    min={1}
                    defaultValue={+(1 + beat - song.boundaries[bar]).toFixed(6)}
                    onBlur={(e) => {
                      const start = song.boundaries[bar] + +e.target.value - 1;
                      e.target.value = String(1 + beat - song.boundaries[bar]);
                      if (
                        Math.abs(start - beat) < 1e-6 ||
                        start < song.boundaries[bar] ||
                        start >= song.boundaries[bar + 1]
                      )
                        return;
                      if (note) patch({ start }, start);
                      else go(start);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                </label>
                <label>
                  Length ♩
                  <input
                    key={part + "-" + beat + "-" + note?.duration}
                    type="number"
                    min="0"
                    step=".25"
                    disabled={!note}
                    defaultValue={note?.duration ?? ""}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      if (!note) return;
                      const duration = +e.target.value;
                      e.target.value = String(note.duration);
                      if (duration !== note.duration) patch({ duration });
                    }}
                  />
                </label>
              </div>
              {note && (
                <>
                  <div className="toolLine">
                    <button aria-label="Lower pitch" onClick={() => shiftPitch(-1)}>
                      <ArrowDown />
                    </button>
                    <button aria-label="Raise pitch" onClick={() => shiftPitch(1)}>
                      <ArrowUp />
                    </button>
                    {[false, true].map((all) => (
                      <button
                        key={String(all)}
                        onClick={() =>
                          playNotes(
                            output(),
                            all
                              ? [...song.tracks, ...(song.backing ?? []).map((b) => b.notes)].flatMap((t) =>
                                  t.filter((n) => n.start <= beat && n.start + n.duration > beat),
                                )
                              : [note],
                          )
                        }
                      >
                        <Volume2 />
                        {all ? "Chord" : "Note"}
                      </button>
                    ))}
                  </div>
                  <div className="row">
                    <label htmlFor="cents">Tuning · cents</label>
                    <input
                      type="number"
                      key={part + "-" + beat + "-" + note.cents}
                      min="-100"
                      max="100"
                      id="cents"
                      defaultValue={note.cents}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const cents = Math.round(Math.min(100, Math.max(-100, +e.target.value)));
                        if (cents !== note.cents) patch({ cents });
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    aria-label="Pitch offset"
                    min="-100"
                    max="100"
                    value={note.cents}
                    style={{ backgroundSize: (note.cents + 100) / 2 + "% 100%" }}
                    onChange={(e) => patch({ cents: +e.target.value })}
                  />
                  <select
                    aria-label="Tuning presets"
                    value=""
                    onChange={(e) => patch({ cents: +e.target.value })}
                  >
                    <option disabled value="">
                      Tune against root…
                    </option>
                    <option value="0">Equal temperament</option>
                    {intervals.map(([name, v]) => (
                      <option key={v} value={v}>
                        {name} · {signed(v)}¢
                      </option>
                    ))}
                  </select>
                </>
              )}
            </section>
            {bar > 0 && (
              <section>
                <h2>Key from bar {bar + 1}</h2>
                <select
                  aria-label="Key change"
                  value={song.keyChanges?.some((m) => m.bar === bar) ? keyName(currentKey) : ""}
                  onChange={(e) => {
                    const key = keys.find((k) => keyName(k) === e.target.value);
                    const changes = (song.keyChanges ?? []).filter((m) => m.bar !== bar);
                    if (key) changes.push({ bar, key });
                    edit({ keyChanges: changes.sort((a, b) => a.bar - b.bar) });
                  }}
                >
                  <option value="">Continue in {keyName(keyAt(song, bar - 1))}</option>
                  {keys.map((k) => (
                    <option key={keyName(k)}>{keyName(k)}</option>
                  ))}
                </select>
              </section>
            )}
            <Voices song={song} part={part} beat={beat} edit={edit} />
          </aside>
        </div>
      </fieldset>
      {song.assets.length > 0 && (
        <details className="instructions">
          <summary>Original import checks</summary>
          <Checks song={song} />
          {!file && (
            <a download href={"/api/songs/" + song.id + "/archive"}>
              <Download size={16} />
              Original ZIP
            </a>
          )}
        </details>
      )}
    </main>
  );
}
