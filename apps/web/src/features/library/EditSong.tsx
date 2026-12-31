import { useQuery } from "@tanstack/react-query";
import { cache, library, rememberScore, score as scoreQuery } from "../../app/queries";
import { Loading } from "../../shared/ui/Loading";
import { Dialog } from "radix-ui";
import { Lyrics } from "./Lyrics";
import { Voices } from "./Voices";
import { Measures } from "./Measures";
import { rowsOf, Staff } from "./Staff";
import { TempoEditor } from "./TempoEditor";
import { Practice } from "../practice/audio/engine";
import "./editor.css";

import { Checks, Decisions } from "./Checks";
import { keyName, keys, signs } from "@utantill/core/keySignature";
import { output } from "../../shared/audio/output";
import { type ClipboardEvent, useState, useEffect, useMemo, useRef } from "react";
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
  MessageSquare,
} from "lucide-react";
import { Button } from "../../shared/ui/button";
import { barAt, frequency } from "@utantill/core/music";
import {
  activeKeys,
  attacks,
  enterNote,
  findVoice,
  isAttack,
  letterPitch,
  lineOf,
  middleLine,
  midiOf,
  nameOf,
  noteAt,
  patchNote,
  pasteLyrics,
  playOrder,
  positionOf,
  quarters,
  removeNote,
  scoreProblem,
  setDuration,
  setKey,
  setLyric,
  setMeta,
  setPitch,
  soundingAt,
  splitNote,
  syllableText,
  ticks,
  transpose,
  underlay,
  unroll,
  verses as versesOf,
  writtenStarts,
  type At,
  type Meta,
  type Note,
  type Pitch,
  type Score,
  type Voice,
} from "@utantill/core/score";
import type { CommentAnchor, ImportOverrides, SongRecord } from "@utantill/core/api";
import { signed } from "@utantill/core/take";
import type { Plan } from "@utantill/core/changeset";
import { CommentsPanel, type CommentTarget } from "../comments";
import { Back, PracticeLink } from "./SongInfo";
import { createSong, importSong, saveSong, SongRequestError } from "./client";
import type { Base, Recovery, Selection } from "./draftStore";
import { useDraft } from "./useDraft";

const intervals = [
  ["Major third", -14],
  ["Minor third", 16],
  ["Perfect fifth", 2],
  ["Harmonic seventh", -31],
] as const;
// Tones as fractional MIDI numbers.
function playTones(ctx: AudioContext, tones: number[]) {
  void ctx.resume();
  const start = ctx.currentTime + 0.02;
  for (const tone of tones) {
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = frequency(tone);
    gain.gain
      .setValueAtTime(0, start)
      .linearRampToValueAtTime(0.12, start + 0.02)
      .exponentialRampToValueAtTime(0.001, start + 1.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 1.65);
  }
}
const tones = (n: Note) => n.pitches.map((p, i) => midiOf(p) + (i ? 0 : (n.cents ?? 0) / 100));

export function EditSong() {
  const { id } = useParams({ strict: false });
  const { data: record, error } = useQuery(scoreQuery(id!));
  if (!record)
    return error ? (
      <main className="wrap catalog">
        <Back />
        {error.message}
      </main>
    ) : (
      <Loading>Loading score…</Loading>
    );
  return <Editor key={id} initial={record} />;
}

type Snapshot = { score: Score; selection: Selection };
const durations = [4, 2, 1, 0.5, 0.25].map(ticks);
const labels = ["Whole", "Half", "Quarter", "Eighth", "Sixteenth"];
const firstSelection = (score: Score): Selection => ({ voice: score.parts[0].voices[0].id, m: 0, offset: 0 });
const hasVoice = (score: Score, id: string) => score.parts.some((p) => p.voices.some((v) => v.id === id));

// Checks structure only, so a title or name being typed does not block edits.
function structural(score: Score) {
  const named = (name: string) => name.trim() || "Untitled";
  return scoreProblem({
    ...score,
    title: named(score.title),
    bpm: Number.isInteger(score.bpm) && score.bpm >= 20 && score.bpm <= 300 ? score.bpm : 100,
    parts: score.parts.map((p) => ({
      ...p,
      name: named(p.name),
      voices: p.voices.map((v) => ({ ...v, name: named(v.name) })),
    })),
  });
}
// The tick where a note and the notes tied on from it end.
function endOf(voice: Voice, note: Note, starts: number[]) {
  let i = voice.notes.indexOf(note);
  while (voice.notes[i].tie && voice.notes[i + 1]) i++;
  const last = voice.notes[i];
  return starts[last.m] + last.offset + last.duration;
}
// Positions the cursor can stop at: notes and the start of each rest.
function slots(voice: Voice, starts: number[]) {
  const out: number[] = [];
  let k = 0;
  for (let m = 0; m < starts.length - 1; m++) {
    let cursor = starts[m];
    for (; voice.notes[k]?.m === m; k++) {
      const n = voice.notes[k];
      const at = starts[m] + n.offset;
      if (at > cursor) out.push(cursor);
      out.push(at);
      cursor = at + n.duration;
    }
    if (cursor < starts[m + 1]) out.push(cursor);
  }
  return out;
}

export function Editor({
  initial,
  file,
  overrides,
  recovered,
}: {
  initial: Base | SongRecord;
  file?: File;
  overrides?: ImportOverrides;
  recovered?: Recovery;
}) {
  const [base, setBase] = useState<Base>(recovered?.base ?? initial);
  const [state, set] = useState<Snapshot>(() => {
    const score = recovered?.score ?? initial.score;
    const selection = recovered?.selection;
    return { score, selection: selection && hasVoice(score, selection.voice) ? selection : firstSelection(score) };
  });
  const { score, selection } = state;
  const undo = useRef<Snapshot[]>([]),
    redo = useRef<Snapshot[]>([]);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [playing, show] = useState<number>();
  const [entry, setEntry] = useState(durations[2]);
  const [solo, setSolo] = useState(true);
  const rows = rowsOf(score);
  const [hidden, hide] = useState<string[]>(() => rows.filter((r) => r.part.role !== "voice").map((r) => r.voice.id));
  const [numbers, showNumbers] = useState(true);
  const [tuning, showTuning] = useState(true);
  const [editing, inline] = useState(false);
  const [metadata, details] = useState(false);
  const [discussing, discuss] = useState(false);
  const [verse, setVerse] = useState(1);
  const [plan, setPlan] = useState<{ plan: Plan; changes: string[] }>();
  const planFile = useRef<HTMLInputElement>(null);
  const lyric = useRef<HTMLInputElement>(null);
  const player = useRef<Practice>(undefined);
  const navigate = useNavigate();
  const dirty = !!recovered || score !== base.score;
  const draft = !base.id;
  const [conflict, setConflict] = useState(false);
  const backup = useDraft({ score, base, file, overrides, selection }, dirty, recovered);
  useEffect(() => {
    if (dirty || busy || editing || playing !== undefined || initial.revision <= base.revision) return;
    undo.current = [];
    redo.current = [];
    setConflict(false);
    setBase(initial);
    set({ score: initial.score, selection: firstSelection(initial.score) });
  }, [initial, base, dirty, busy, editing, playing]);
  useBlocker({
    disabled: !dirty && !busy,
    enableBeforeUnload: busy || (dirty && backup.status !== "saved"),
    shouldBlockFn: () =>
      busy ||
      (backup.status !== "saved" &&
        !window.confirm("Leave without a current local backup? Your latest edits may be lost.")),
  });

  const starts = useMemo(() => writtenStarts(score), [score]);
  const verseList = useMemo(() => versesOf(score), [score]);
  const verses = useMemo(() => (verseList.includes(verse) ? verseList : [...verseList, verse]), [verseList, verse]);
  const { part, voice } = findVoice(score, selection.voice);
  const voiceId = voice.id;
  const note = noteAt(voice, selection);
  const sounding = soundingAt(voice, selection);
  const attack = note && isAttack(voice.notes, voice.notes.indexOf(note), verse) ? note : undefined;
  const measure = score.measures[selection.m];
  const here = starts[selection.m] + selection.offset;
  const length = note ? endOf(voice, note, starts) - here : 0;
  const key = activeKeys(score)[selection.m];
  const shown = rows.filter((r) => r.voice.id === voiceId || !hidden.includes(r.voice.id)).map((r) => r.voice.id);
  const vocal = rows.filter((r) => r.part.role === "voice");
  const names = vocal.map((r) => r.voice.name.trim());
  const valid =
    score.title.trim() &&
    Number.isInteger(score.bpm) &&
    score.bpm >= 40 &&
    score.bpm <= 160 &&
    rows.every((r) => r.voice.name.trim() && r.part.name.trim()) &&
    new Set(names).size === names.length;
  let passes = 0;
  try {
    passes = playOrder(score).filter((p) => p.m === selection.m).length;
  } catch {
    // Reported by validation.
  }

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
    const played = unroll(score, { id: "editor-preview", revision: base.revision });
    const e = new Practice(() => {});
    player.current = e;
    e.load(played);
    const line = Math.max(
      0,
      played.lines.findIndex((l) => l.voice === voiceId),
    );
    e.select(line);
    if (solo) e.levels = e.parts.map((_, i) => Number(i === line));
    const bar = played.writtenBars!.indexOf(selection.m);
    e.seek(bar < 0 ? 0 : played.boundaries[bar] + quarters(selection.offset));
    e.play();
    // The cursor shows the played position on the written measure.
    const written = (beat: number) => {
      const b = barAt(played, beat);
      return quarters(starts[played.writtenBars![b]]) + beat - played.boundaries[b];
    };
    function draw() {
      if (player.current !== e) return;
      e.tick();
      if (!e.running) {
        fail(e.error);
        stop();
        return;
      }
      show(written(e.position));
      requestAnimationFrame(draw);
    }
    draw();
  }
  function go(at: At, voice = voiceId) {
    stop();
    fail("");
    set((old) => ({ ...old, selection: { voice, m: at.m, offset: at.offset } }));
  }
  // Applies a pure edit, validates it and records undo. `next` moves the
  // selection, optionally computed from the new score.
  function edit(change: (score: Score) => Score, next?: Partial<Selection> | ((score: Score) => Partial<Selection>)) {
    if (busy) return;
    stop();
    let result: Score;
    try {
      result = change(score);
    } catch (err) {
      fail((err as Error).message);
      return;
    }
    if (result === score) return;
    const problem = structural(result);
    if (problem) {
      fail(problem);
      return;
    }
    fail("");
    undo.current = [...undo.current.slice(-99), state];
    redo.current = [];
    const moved = { ...selection, ...(typeof next === "function" ? next(result) : next) };
    set({ score: result, selection: hasVoice(result, moved.voice) ? moved : firstSelection(result) });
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
  async function openPlan(input: File) {
    try {
      // Load the plan schema and changeset code only when a plan is opened.
      const { planSchema, applyChangeset } = await import("@utantill/core/changeset");
      const parsed = planSchema.safeParse(JSON.parse(await input.text()));
      if (!parsed.success) throw Error("This file is not a Utantill plan. Create one with utantill plan.");
      const next = parsed.data;
      if (next.song !== base.id) throw Error(`This plan is for “${next.title}”.`);
      if (next.revision !== base.revision)
        throw Error(
          `This plan was made from v${next.revision}, but the song is at v${base.revision}. Dump the song and plan again.`,
        );
      if (dirty) throw Error("Save or undo your edits before opening a plan.");
      const applied = applyChangeset(score, next.changeset);
      const problem = scoreProblem(applied.score);
      if (problem) throw Error(problem);
      edit(() => applied.score);
      setPlan({ plan: next, changes: applied.changes });
    } catch (err) {
      fail(err instanceof SyntaxError ? "This file is not valid JSON." : (err as Error).message);
    }
  }
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    const words = underlay(text);
    if (words.length < 2 || !attack) return;
    e.preventDefault();
    edit(
      (s) => pasteLyrics(s, voiceId, attack.id, verse, text),
      (s) => {
        const line = attacks(findVoice(s, voiceId).voice, verse);
        const last = line[line.findIndex((n) => n.id === attack.id) + words.length - 1];
        return { m: last.m, offset: last.offset };
      },
    );
  }
  function move(direction: number) {
    const list = slots(voice, starts);
    const t = direction > 0 ? list.find((x) => x > here) : list.filter((x) => x < here).at(-1);
    if (t !== undefined) go(positionOf(score, t, starts));
  }
  function shiftPitch(delta: number) {
    if (note) edit((s) => transpose(s, voiceId, note.id, delta));
  }
  function enterLetter(letter: string) {
    const before = voice.notes.filter((n) => starts[n.m] + n.offset < here).at(-1);
    const reference = note ?? before;
    const pitch = letterPitch(letter, key, reference ? lineOf(reference.pitches[0]) : middleLine[part.clef]);
    if (note) edit((s) => setPitch(s, voiceId, note.id, pitch));
    else if (!sounding) insert(pitch);
  }
  // Enters a note into the rest. A typed pitch moves on to the following rest.
  function insert(typed?: Pitch) {
    const before = voice.notes.filter((n) => starts[n.m] + n.offset < here).at(-1);
    const pitch = typed ?? before?.pitches[0] ?? { step: "C", alter: 0, octave: part.clef === "bass" ? 3 : 4 };
    edit(
      (s) => enterNote(s, voiceId, selection, entry, pitch),
      (s) => {
        if (!typed) return {};
        const v = findVoice(s, voiceId).voice;
        const end = endOf(v, noteAt(v, selection)!, starts);
        return end < starts.at(-1)! ? positionOf(s, end, starts) : {};
      },
    );
  }
  async function save() {
    if (busy || !valid) return;
    stop();
    wait(true);
    fail("");
    try {
      const saved = !draft
        ? await saveSong(base.id, base.revision, score)
        : file
          ? await importSong(file, "save", overrides, recovered || score !== initial.score ? score : undefined)
          : await createSong(score);
      rememberScore(saved);
      setConflict(false);
      setPlan(undefined);
      if (draft || recovered) {
        try {
          await backup.clear();
        } catch {
          window.alert("Saved to the library. Check for an older local draft before resuming it.");
        }
        await navigate({ to: "/library/$id", params: { id: saved.id }, ignoreBlocker: true, replace: true });
      } else {
        setBase(saved);
        set({ ...state, score: saved.score });
      }
    } catch (err) {
      if (err instanceof SongRequestError && err.status === 409) {
        setConflict(true);
        void cache.invalidateQueries({ queryKey: scoreQuery(base.id).queryKey });
        void cache.invalidateQueries({ queryKey: library.queryKey });
      } else fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  function meta(patch: Meta) {
    edit((s) => setMeta(s, patch));
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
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
      else if ((e.key === "Delete" || e.key === "Backspace") && note) edit((s) => removeNote(s, voiceId, note.id));
      else if (/^[a-g]$/i.test(e.key)) enterLetter(e.key);
      else if (e.key.toLowerCase() === "l" && attack) {
        stop();
        inline(true);
      } else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Comment anchors use written ids.
  const describe = (anchor: CommentAnchor) => {
    if (anchor.kind === "song") return "Whole song";
    const named = anchor.voice ? rows.find((r) => r.voice.id === anchor.voice)?.voice.name : undefined;
    if (anchor.kind === "measure") {
      const m = score.measures.find((x) => x.id === anchor.measure);
      return (named ? named + ", " : "") + "bar " + (m?.label ?? "?");
    }
    const n = rows.find((r) => r.voice.id === anchor.voice)?.voice.notes.find((x) => x.id === anchor.note);
    return (
      (named ?? "Voice") + (n ? ", bar " + score.measures[n.m].label + " · " + nameOf(n.pitches[0]) : " · removed note")
    );
  };
  const targets: CommentTarget[] = [
    ...(note ? [{ label: "This note", anchor: { kind: "note", voice: voiceId, note: note.id } as const }] : []),
    { label: voice.name + ", bar " + measure.label, anchor: { kind: "measure", measure: measure.id, voice: voiceId } },
    { label: "Bar " + measure.label + ", all voices", anchor: { kind: "measure", measure: measure.id } },
    { label: "Whole song", anchor: { kind: "song" } },
  ];
  function openAnchor(anchor: CommentAnchor) {
    if (anchor.kind === "measure") {
      const m = score.measures.findIndex((x) => x.id === anchor.measure);
      if (m >= 0) go({ m, offset: 0 }, anchor.voice && hasVoice(score, anchor.voice) ? anchor.voice : voiceId);
    } else if (anchor.kind === "note" && hasVoice(score, anchor.voice)) {
      const n = findVoice(score, anchor.voice).voice.notes.find((x) => x.id === anchor.note);
      if (n) go(n, anchor.voice);
    }
  }

  return (
    <main className="wrap catalog editor">
      <div className="row heading">
        <div className="actions">
          <Back />
          <h1>{score.title || "Untitled"}</h1>
          <Dialog.Root open={metadata} onOpenChange={details}>
            <Dialog.Trigger asChild>
              <Button disabled={busy} variant="outline">
                Song details
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="overlay" />
              <Dialog.Content className="dialog popup catalog editor songDetails" aria-describedby={undefined}>
                <Dialog.Title>Song details</Dialog.Title>
                <div className="metaFields">
                  <label>
                    Title
                    <input value={score.title} maxLength={300} onChange={(e) => meta({ title: e.target.value })} />
                  </label>
                  {(["composer", "lyricist", "arranger"] as const).map((field) => (
                    <label key={field}>
                      {field[0].toUpperCase() + field.slice(1)}
                      <input
                        value={score[field] ?? ""}
                        maxLength={300}
                        onChange={(e) =>
                          meta({ [field]: field === "composer" ? e.target.value : e.target.value || undefined })
                        }
                      />
                    </label>
                  ))}
                  <label>
                    Opening key
                    <select
                      value={keyName(activeKeys(score)[0])}
                      onChange={(e) =>
                        edit((s) =>
                          setKey(
                            s,
                            0,
                            keys.find((k) => keyName(k) === e.target.value),
                          ),
                        )
                      }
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
                      value={score.bpm || ""}
                      onChange={(e) => meta({ bpm: +e.target.value })}
                    />
                  </label>
                  <label title="Play the whole form this many times, one verse each time. For verses printed without repeat marks.">
                    Times through
                    <select value={score.throughs} onChange={(e) => meta({ throughs: +e.target.value })}>
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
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
              ? backup.status === "saved"
                ? "Draft saved on this device"
                : "Unsaved changes"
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
          {!draft && (
            <Button variant="outline" aria-pressed={discussing} onClick={() => discuss(!discussing)}>
              <MessageSquare />
              Comments
            </Button>
          )}
          {!draft && !dirty && (
            <PracticeLink
              song={{ id: base.id, title: score.title }}
              part={part.role === "voice" ? voice.name : undefined}
            />
          )}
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
        <p className="problem" role="alert">
          Local backup failed. Check storage or another open tab. Keep this page open until you save.
        </p>
      )}
      {backup.status === "failed" && !dirty && (
        <p role="alert">Check the library for an older local draft. It could not be removed.</p>
      )}
      {conflict && dirty && (
        <div className="row problem" role="alert">
          <span>
            A newer version exists. Your changes to v{base.revision} are still here. Compare them before reapplying
            edits.
          </span>
          <Button asChild variant="outline">
            <a href={"/library/" + encodeURIComponent(base.id)} target="_blank" rel="noopener noreferrer">
              Open latest in new tab
            </a>
          </Button>
        </div>
      )}
      {plan && (
        <section className="planReview" aria-label="Opened plan">
          <div className="row">
            <strong>
              Plan applied · {plan.changes.length} {plan.changes.length === 1 ? "change" : "changes"}
            </strong>
            <span>Check each bar and play it, then save. Undo removes the plan.</span>
            <span className="spacer" />
            <Button variant="ghost" onClick={() => setPlan(undefined)}>
              Hide
            </Button>
          </div>
          <ol>
            {plan.plan.changes.map((c, i) => (
              <li key={i}>
                <b>{c.target}</b> · {c.why}
              </li>
            ))}
          </ol>
          <div className="toolLine">
            {plan.plan.diff.map((d, i) => {
              const target = rows.find((r) => r.voice.name === d.voice)?.voice.id ?? voiceId;
              return (
                <button
                  key={i}
                  aria-pressed={target === voiceId && selection.m === d.m}
                  onClick={() => go({ m: d.m, offset: 0 }, target)}
                >
                  {d.voice} · bar {d.bar}
                </button>
              );
            })}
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
                aria-pressed={shown.length === rows.length}
                onClick={() =>
                  hide(shown.length === rows.length ? rows.filter((r) => r.part !== part).map((r) => r.voice.id) : [])
                }
              >
                All voices
              </button>
              {rows.map((r) => (
                <button
                  key={r.voice.id}
                  className={r.divisi ? "divisi" : undefined}
                  aria-pressed={shown.includes(r.voice.id)}
                  disabled={shown.length === 1 && r.voice.id === voiceId}
                  onClick={() => {
                    const visible = shown.includes(r.voice.id);
                    const next = visible ? shown.filter((id) => id !== r.voice.id) : [...shown, r.voice.id];
                    hide(rows.map((x) => x.voice.id).filter((id) => !next.includes(id)));
                    if (r.voice.id === voiceId && visible) go(selection, next[0]);
                  }}
                >
                  {r.voice.name || "Voice"}
                </button>
              ))}
              <span className="spacer" />
              <button aria-pressed={numbers} onClick={() => showNumbers(!numbers)}>
                Bar numbers
              </button>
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
                  disabled={!!sounding && !note}
                  aria-pressed={(note ? length : entry) === d}
                  onClick={() => {
                    if (note) edit((s) => setDuration(s, voiceId, note.id, d));
                    else setEntry(d);
                  }}
                >
                  <span>{String.fromCodePoint([0xe1d2, 0xe1d3, 0xe1d5, 0xe1d7, 0xe1d9][i])}</span>
                </button>
              ))}
              {([1, 0.5, 0.25] as const).map((value, i) => {
                const d = ticks((value * 2) / 3);
                const label = labels[i + 2] + " triplet";
                return (
                  <button
                    key={label}
                    aria-label={label}
                    title={label}
                    disabled={!!sounding && !note}
                    aria-pressed={(note ? length : entry) === d}
                    onClick={() => (note ? edit((s) => setDuration(s, voiceId, note.id, d)) : setEntry(d))}
                  >
                    <span>{String.fromCodePoint(0xe1d5 + i * 2)}</span>₃
                  </button>
                );
              })}
              <button
                disabled={!note || !durations.some((d) => d === length || d * 1.5 === length)}
                title="Toggle dot"
                onClick={() =>
                  note &&
                  edit((s) =>
                    setDuration(s, voiceId, note.id, durations.includes(length) ? length * 1.5 : length / 1.5),
                  )
                }
              >
                ●
              </button>
              <i />
              {signs.map((sign, i) => (
                <button
                  key={i}
                  disabled={!note}
                  aria-pressed={note?.pitches[0].alter === i - 2}
                  onClick={() =>
                    note && edit((s) => setPitch(s, voiceId, note.id, { ...note.pitches[0], alter: i - 2 }, true))
                  }
                >
                  {sign || "♮"}
                </button>
              ))}
              <i />
              <button disabled={!note} onClick={() => note && edit((s) => splitNote(s, voiceId, note.id))}>
                <Scissors />
                Split
              </button>
              {note ? (
                <button onClick={() => edit((s) => removeNote(s, voiceId, note.id))}>Rest</button>
              ) : sounding ? (
                <button onClick={() => go(sounding)}>Select held note</button>
              ) : (
                <button onClick={() => insert()}>
                  <Plus />
                  Note
                </button>
              )}
            </div>
            <Staff
              score={score}
              shown={shown}
              selection={selection}
              verses={verses}
              verse={verse}
              playing={playing}
              select={(v, at) => go(at, v)}
              numbers={numbers}
              tuning={tuning}
              editing={editing}
              close={() => inline(false)}
              paste={paste}
              write={(text) => attack && edit((s) => setLyric(s, voiceId, attack.id, verse, text))}
              advance={(direction, hyphen) => {
                if (!attack) return;
                const line = attacks(voice, verse);
                const next = line[line.indexOf(attack) + direction];
                if (hyphen)
                  edit(
                    (s) =>
                      setLyric(
                        s,
                        voiceId,
                        attack.id,
                        verse,
                        syllableText(attack.lyrics?.[verse]).replace(/[-_]+$/, "") + "-",
                      ),
                    next,
                  );
                else if (next) go(next);
              }}
            />
            <div className="toolLine statusLine">
              <button aria-label="Previous note" disabled={!here} onClick={() => move(-1)}>
                <ChevronLeft />
              </button>
              <strong>
                Bar {measure.label} · ♩ {+(quarters(selection.offset) + 1).toFixed(3)} · verse {verse}
                {passes > 1 && " · played " + passes + " times"}
              </strong>
              <button
                aria-label="Next note"
                disabled={(note ? here + length : here) >= starts.at(-1)!}
                onClick={() => move(1)}
              >
                <ChevronRight />
              </button>
              <span>A–G pitch &nbsp; ← → notes &nbsp; ↑ ↓ semitone &nbsp; Shift ↑ ↓ octave &nbsp; L lyrics</span>
            </div>
            <div className="lower">
              <Lyrics
                score={score}
                voice={voiceId}
                note={attack}
                verse={verse}
                verses={verses}
                setVerse={setVerse}
                lyric={lyric}
                edit={(change, at) => edit(change, at && { m: at.m, offset: at.offset })}
                paste={paste}
                go={(at) => go(at)}
              />
              <TempoEditor
                key={here + "-" + score.bpm + "-" + JSON.stringify(score.tempos)}
                score={score}
                at={selection}
                edit={edit}
                select={(at) => go(at)}
              />
            </div>
          </div>
          <aside>
            {discussing && !draft && (
              <CommentsPanel
                songId={base.id}
                targets={targets}
                describe={describe}
                onOpen={openAnchor}
                onClose={() => discuss(false)}
              />
            )}
            <section>
              <h2>
                {voice.name} · {note ? (attack ? "Note" : "Tied note") : sounding ? "Held note" : "Rest"}{" "}
                <small>{note && nameOf(note.pitches[0]) + " · " + frequency(tones(note)[0]).toFixed(2) + " Hz"}</small>
              </h2>
              <div className="toolLine">
                <label>
                  Start ♩
                  <input
                    key={voiceId + "-" + here}
                    type="number"
                    step=".25"
                    min={1}
                    defaultValue={+(1 + quarters(selection.offset)).toFixed(6)}
                    onBlur={(e) => {
                      const offset = ticks(+e.target.value - 1);
                      e.target.value = String(+(1 + quarters(selection.offset)).toFixed(6));
                      if (offset !== selection.offset && offset >= 0 && offset < measure.length)
                        go({ m: selection.m, offset });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                </label>
                <label>
                  Length ♩
                  <input
                    key={voiceId + "-" + here + "-" + length}
                    type="number"
                    min="0"
                    step=".25"
                    disabled={!note}
                    defaultValue={note ? +quarters(length).toFixed(6) : ""}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      if (!note) return;
                      const value = ticks(+e.target.value);
                      e.target.value = String(+quarters(length).toFixed(6));
                      if (value > 0 && value !== length) edit((s) => setDuration(s, voiceId, note.id, value));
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
                          playTones(
                            output(),
                            all
                              ? rows.flatMap((r) => {
                                  const n = soundingAt(r.voice, selection);
                                  return n ? tones(n) : [];
                                })
                              : tones(note),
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
                      key={voiceId + "-" + here + "-" + note.cents}
                      min="-100"
                      max="100"
                      id="cents"
                      defaultValue={note.cents ?? 0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const cents = Math.round(Math.min(100, Math.max(-100, +e.target.value)));
                        if (cents !== (note.cents ?? 0)) edit((s) => patchNote(s, voiceId, note.id, { cents }));
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    aria-label="Pitch offset"
                    min="-100"
                    max="100"
                    value={note.cents ?? 0}
                    style={{ backgroundSize: ((note.cents ?? 0) + 100) / 2 + "% 100%" }}
                    onChange={(e) => edit((s) => patchNote(s, voiceId, note.id, { cents: +e.target.value }))}
                  />
                  <select
                    aria-label="Tuning presets"
                    value=""
                    onChange={(e) => edit((s) => patchNote(s, voiceId, note.id, { cents: +e.target.value }))}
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
            <Measures score={score} m={selection.m} verses={verses} edit={edit} />
            <Voices score={score} voice={voiceId} edit={(change, v) => edit(change, v ? { voice: v } : undefined)} />
          </aside>
        </div>
      </fieldset>
      {(base.assets.length > 0 || !!base.decisions?.length) && (
        <details className="instructions">
          <summary>Original import checks</summary>
          <Decisions decisions={base.decisions ?? []} score={score} overrides={overrides} />
          <Checks assets={base.assets} />
          {!file && base.id && (
            <a download href={"/api/songs/" + encodeURIComponent(base.id) + "/source"}>
              <Download size={16} />
              Original ZIP
            </a>
          )}
        </details>
      )}
    </main>
  );
}
