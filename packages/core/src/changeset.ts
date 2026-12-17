import { z } from "zod";
import { scoreProblem, underlay } from "./edit";
import { keyAt, notation } from "./keySignature";
import { voiceNames, type Song, type VoiceNote } from "./music";
import { barTokens, parseDuration, parsePitch, round } from "./notation";
import { passes, playedBars, printedBar, printedLabel, writtenCount } from "./passes";
import { voiceSchema } from "./report";

// A changeset is what an agent writes after comparing a score with its source.
// Bars use printed numbers, so they match the PDF. A plan is the deterministic
// result: the full corrected lines, a reviewable diff and the base revision.

const bars = z.union([z.string().trim().min(1), z.number().int().positive()]);
export const changeSchema = z
  .object({
    why: z.string().trim().min(1),
    voices: z.union([z.string().trim().min(1), z.array(z.string().trim().min(1)).min(1)]),
    bars: bars.optional(),
    played: bars.optional(),
    verse: z.number().int().positive().optional(),
    notes: z.string().optional(),
    lyrics: z.string().optional(),
  })
  .strict()
  .refine((c) => (c.bars === undefined) !== (c.played === undefined), "Give either bars (printed) or played.")
  .refine((c) => c.played === undefined || c.verse === undefined, "verse only applies to printed bars.")
  .refine((c) => c.notes !== undefined || c.lyrics !== undefined, "Give notes, lyrics or both.");
export const changesetSchema = z
  .object({
    format: z.literal("utantill-changeset/1").optional(),
    song: z.string().trim().min(1),
    revision: z.number().int().positive(),
    changes: z.array(changeSchema).min(1).max(2000),
  })
  .strict();
export type Changeset = z.infer<typeof changesetSchema>;
export type Change = z.infer<typeof changeSchema>;

const tokens = z.object({ notes: z.array(z.string()), words: z.array(z.string()) });
export const diffSchema = z.object({
  voice: z.string(),
  part: z.number().int(),
  bar: z.number().int(),
  printed: z.string(),
  verse: z.number().int(),
  before: tokens,
  after: tokens,
});
export type BarDiff = z.infer<typeof diffSchema>;
export const planSchema = z.object({
  format: z.literal("utantill-plan/1"),
  source: z.string(),
  createdAt: z.string(),
  song: z.string(),
  title: z.string(),
  baseRevision: z.number().int(),
  changes: z.array(z.object({ why: z.string(), target: z.string() })),
  diff: z.array(diffSchema),
  tracks: z.array(z.array(voiceSchema)).min(1).max(16),
});
export type Plan = z.infer<typeof planSchema>;

export class ChangesetError extends Error {}
const eps = 1e-6;

function voicesFor(song: Song, voices: Change["voices"]) {
  const names = voiceNames(song);
  const wanted = voices === "all" ? [...names] : typeof voices === "string" ? [voices] : voices;
  return wanted.map((name) => {
    const i = names.findIndex((n) => n.toLowerCase() === name.toLowerCase());
    if (i < 0) throw new ChangesetError(`Unknown voice “${name}”. Voices: ${names.join(", ")}.`);
    return i;
  });
}

function range(value: string | number) {
  const text = String(value).trim();
  const match = /^(\S+?)(?:\s*[-–]\s*(\S+))?$/.exec(text);
  if (!match) throw new ChangesetError(`Cannot read bar range “${text}”.`);
  return [match[1], match[2] ?? match[1]] as const;
}

// Played bars for a change. Lyrics address one pass. Notes without a verse
// change every pass through the printed bars, because a repeat repeats them.
function sequences(song: Song, change: Change, lyrics: boolean): number[][] {
  const count = song.boundaries.length - 1;
  if (change.played !== undefined) {
    const [from, to] = range(change.played).map(Number);
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > count)
      throw new ChangesetError(`Played bars ${change.played} are outside 1–${count}.`);
    return [Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i)];
  }
  const [first, last] = range(change.bars!);
  const labels = Array.from({ length: writtenCount(song) }, (_, w) => printedLabel(song, w));
  const find = (label: string) => {
    const found = labels.flatMap((l, w) => (l === label ? [w] : []));
    if (!found.length) throw new ChangesetError(`No printed bar ${label}.`);
    if (found.length > 1)
      throw new ChangesetError(`Printed bar ${label} appears ${found.length} times. Use played bar numbers from the dump.`);
    return found[0];
  };
  const from = find(first),
    to = find(last);
  if (to < from) throw new ChangesetError(`Bar range ${change.bars} runs backwards.`);
  const played = playedBars(song);
  const written = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const times = (w: number) => played.get(w) ?? [];
  if (change.verse !== undefined) {
    return [
      written.map((w) => {
        const bar = times(w)[change.verse! - 1];
        if (bar === undefined)
          throw new ChangesetError(
            `Printed bar ${labels[w]} is played ${times(w).length} time(s), so it has no verse ${change.verse}.`,
          );
        return bar;
      }),
    ];
  }
  const repeated = written.find((w) => times(w).length > 1);
  if (lyrics && repeated !== undefined)
    throw new ChangesetError(
      `Printed bar ${labels[repeated]} is played ${times(repeated).length} times. Add verse: 1–${times(repeated).length} to the lyrics change.`,
    );
  const most = Math.max(...written.map((w) => times(w).length));
  return Array.from({ length: most }, (_, pass) => written.flatMap((w) => times(w)[pass] ?? []));
}

const segments = (text: string) => text.split("|").map((s) => s.trim());

function applyLyrics(song: Song, track: VoiceNote[], bars: number[], text: string, voice: string) {
  const parts = text.includes("|") ? segments(text) : [text];
  if (parts.length > 1 && parts.length !== bars.length)
    throw new ChangesetError(`${voice}: the lyrics have ${parts.length} bar(s) between | but the change covers ${bars.length}.`);
  const attacks = bars.map((bar) => track.filter((n) => n.bar === bar));
  const groups = parts.length > 1 ? attacks : [attacks.flat()];
  const words = parts.map((part) => underlay(part).map((w) => (w === "_" ? "" : w.replace(/‿/g, " "))));
  const replaced = new Map<VoiceNote, string>();
  groups.forEach((notes, i) => {
    if (notes.length !== words[i].length) {
      const where = parts.length > 1 ? "bar " + printedBar(song, bars[i]) : "the change";
      throw new ChangesetError(
        `${voice}: ${where} has ${notes.length} attack(s) but ${words[i].length} syllable(s). Use _ for an attack without a syllable.`,
      );
    }
    notes.forEach((n, j) => replaced.set(n, words[i][j]));
  });
  return track.map((n) => (replaced.has(n) ? { ...n, word: replaced.get(n)! } : n));
}

function applyNotes(song: Song, track: VoiceNote[], bars: number[], text: string, voice: string) {
  const parts = segments(text);
  if (parts.length !== bars.length)
    throw new ChangesetError(`${voice}: the notes have ${parts.length} bar(s) between | but the change covers ${bars.length}.`);
  const { boundaries } = song;
  const covered = new Set(bars);
  const crossing = track.find(
    (n) => covered.has(n.bar) && !covered.has(n.bar + 1) && n.start + n.duration > boundaries[n.bar + 1] + eps,
  );
  if (crossing)
    throw new ChangesetError(
      `${voice}: played bar ${crossing.bar + 2} starts with a note tied from bar ${printedBar(song, crossing.bar)}. Include that bar.`,
    );
  // A note tied in from before the change stays as it is.
  const first = boundaries[bars[0]];
  const held = track.find((n) => n.start < first - eps && n.start + n.duration > first + eps);
  const old = new Map(track.filter((n) => covered.has(n.bar)).map((n) => [Math.round(n.start * 1e6), n]));
  const made: VoiceNote[] = [];
  let pending: VoiceNote | undefined;
  let holding = !!held;
  bars.forEach((bar, i) => {
    const start = boundaries[bar],
      end = boundaries[bar + 1];
    const where = `${voice}, bar ${printedBar(song, bar)}`;
    if (i && bars[i - 1] !== bar - 1 && (pending || holding))
      throw new ChangesetError(`${where}: a tie cannot continue into a bar that is not played next.`);
    let cursor = start;
    const items = parts[i].match(/\[[^\]]*\]\/\S+|\S+/g) ?? [];
    items.forEach((item, j) => {
      const tie = item.length > 1 && item.endsWith("~");
      const body = tie ? item.slice(0, -1) : item;
      const slash = body.lastIndexOf("/");
      const head = body.slice(0, slash);
      const duration = parseDuration(body.slice(slash + 1));
      if (slash < 1 || !duration) throw new ChangesetError(`${where}: cannot read “${item}”. Write pitch/duration, e.g. E4/q.`);
      if (head === "~") {
        if (j) throw new ChangesetError(`${where}: “${item}” can only open a bar.`);
        if (holding) {
          const finish = held!.start + held!.duration;
          const remains = Math.min(finish, end) - start;
          if (Math.abs(remains - duration) > eps || finish > end + eps !== tie)
            throw new ChangesetError(
              `${where}: the note tied from the previous bar lasts ${round(remains)} quarter(s) here${finish > end + eps ? " and continues" : ""}. Include the bar where it starts to change it.`,
            );
          holding = tie;
        } else if (pending) {
          pending.duration = round(pending.duration + duration);
          if (!tie) pending = undefined;
        } else throw new ChangesetError(`${where}: “${item}” continues a tie, but no note is tied into this bar.`);
        cursor += duration;
        return;
      }
      if (!j && (holding || pending))
        throw new ChangesetError(`${where}: a note is tied into this bar. Begin with ~/duration.`);
      if (head === "r") {
        if (tie) throw new ChangesetError(`${where}: a rest cannot be tied.`);
      } else {
        const names = head.startsWith("[") ? head.slice(1, -1).split(/\s+/).filter(Boolean) : [head];
        const [main, ...extra] = names.map((name) => {
          const parsed = parsePitch(name);
          if (!parsed) throw new ChangesetError(`${where}: cannot read pitch “${name}”. Use names like C4, F#3 or Bb4.`);
          return parsed;
        });
        if (!main) throw new ChangesetError(`${where}: empty chord in “${item}”.`);
        const before = old.get(Math.round(cursor * 1e6));
        const plain = notation(keyAt(song, bar)).spell({ ...main, explicit: false });
        const note: VoiceNote = {
          ...main,
          start: round(cursor),
          duration: round(duration),
          bar,
          word: before?.word ?? "",
          cents: before && before.midi === main.midi ? before.cents : 0,
          ...(plain.name !== main.name ? { explicit: true } : {}),
          ...(extra.length ? { extra } : {}),
        };
        made.push(note);
        pending = tie ? note : undefined;
      }
      cursor += duration;
    });
    if (Math.abs(cursor - end) > eps)
      throw new ChangesetError(`${where}: the bar adds up to ${round(cursor - start)} quarter(s) but should be ${round(end - start)}.`);
  });
  if (pending)
    throw new ChangesetError(`${voice}: the last note ties into played bar ${bars.at(-1)! + 2}. Include that bar in the change.`);
  return [...track.filter((n) => !covered.has(n.bar)), ...made].sort((a, b) => a.start - b.start);
}

export function describe(change: Change) {
  const where =
    change.played !== undefined ? "played " + change.played : "bars " + change.bars + (change.verse ? " verse " + change.verse : "");
  const voices = change.voices === "all" ? "all voices" : [change.voices].flat().join(", ");
  const kinds = [change.notes !== undefined && "notes", change.lyrics !== undefined && "lyrics"].filter(Boolean).join(" + ");
  return `${voices} · ${where} · ${kinds}`;
}

export function applyChangeset(song: Song, input: unknown) {
  const parsed = changesetSchema.safeParse(input);
  if (!parsed.success)
    throw new ChangesetError(
      parsed.error.issues.map((i) => (i.path.length ? i.path.join(".") + ": " : "") + i.message).join("\n"),
    );
  const changeset = parsed.data;
  if (changeset.song !== song.id) throw new ChangesetError(`The changeset is for song ${changeset.song}, not ${song.id}.`);
  if (changeset.revision !== song.revision)
    throw new ChangesetError(
      `The changeset was written against revision ${changeset.revision}, but the song is at revision ${song.revision}. Dump it again and check the changes.`,
    );
  const names = voiceNames(song);
  const tracks = song.tracks.map((t) => t.slice());
  const touched = new Set<string>();
  changeset.changes.forEach((change, index) => {
    try {
      for (const part of voicesFor(song, change.voices)) {
        if (change.notes !== undefined)
          for (const bars of sequences(song, change, false)) {
            tracks[part] = applyNotes(song, tracks[part], bars, change.notes, names[part]);
            bars.forEach((b) => touched.add(part + ":" + b));
          }
        if (change.lyrics !== undefined)
          for (const bars of sequences(song, change, true)) {
            tracks[part] = applyLyrics(song, tracks[part], bars, change.lyrics, names[part]);
            bars.forEach((b) => touched.add(part + ":" + b));
          }
      }
    } catch (err) {
      if (err instanceof ChangesetError) throw new ChangesetError(`Change ${index + 1} (${describe(change)}): ${err.message}`);
      throw err;
    }
  });
  const next = { ...song, tracks };
  const problem = scoreProblem(next);
  if (problem) throw new ChangesetError("The corrected score is invalid: " + problem);
  const pass = passes(song);
  const diff: BarDiff[] = [...touched]
    .map((key) => key.split(":").map(Number))
    .sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .flatMap(([part, bar]) => {
      const before = barTokens(song, song.tracks[part], bar);
      const after = barTokens(next, tracks[part], bar);
      if (JSON.stringify(before) === JSON.stringify(after)) return [];
      return [{ voice: names[part], part, bar, printed: printedBar(song, bar), verse: pass[bar], before, after }];
    });
  return { changeset, tracks, diff };
}

export function buildPlan(song: Song, input: unknown, source: string): Plan {
  const { changeset, tracks, diff } = applyChangeset(song, input);
  return {
    format: "utantill-plan/1",
    source,
    createdAt: new Date().toISOString(),
    song: song.id,
    title: song.title,
    baseRevision: song.revision,
    changes: changeset.changes.map((c) => ({ why: c.why, target: describe(c) })),
    diff,
    tracks,
  };
}
