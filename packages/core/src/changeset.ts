import { z } from "zod";
import { notation } from "./keySignature";
import {
  formatDuration,
  measureMarks,
  measureRef,
  measureTokens,
  notesByMeasure,
  parseDuration,
  parsePitches,
  parseWords,
  tokenLines,
  voiceLines,
} from "./notation";
import {
  activeKeys,
  jumpSchema,
  legacyPitch,
  midiOf,
  nameOf,
  scoreProblem,
  type Note,
  type Score,
  type Voice,
} from "./score";

// A changeset is what an agent writes after comparing a score with its
// source. Bars are written measures addressed by printed label, so they match
// the PDF; voices by name; lyrics by verse. A plan is the checked result: the
// changeset, a reviewable diff and the revision it was made against. The
// editor applies the plan's changeset to the current score with
// applyChangeset and refuses a plan made against another revision.

const text = z.string().trim().min(1);
const bars = z.union([text, z.number().int().positive()]);
export const formChangeSchema = z
  .object({
    repeatStart: z.boolean(),
    // Total passes, or null to remove the backward repeat.
    repeatEnd: z.number().int().min(2).max(8).nullable(),
    ending: z.array(z.number().int().min(1).max(8)).min(1).nullable(),
    segno: z.boolean(),
    coda: z.boolean(),
    toCoda: z.boolean(),
    fine: z.boolean(),
    jump: jumpSchema.nullable(),
  })
  .partial()
  .strict();
export const changeSchema = z
  .object({
    why: text,
    bars,
    voices: z.union([text, z.array(text).min(1)]).optional(),
    verse: z.number().int().min(1).max(9).optional(),
    notes: z.string().optional(),
    words: z.string().optional(),
    form: formChangeSchema.optional(),
    // Which verse each pass through these bars sings, replacing their overrides.
    sing: z
      .array(z.object({ pass: z.number().int().min(1), verse: z.number().int().min(1).max(9) }).strict())
      .max(16)
      .optional(),
  })
  .strict()
  .refine((c) => [c.notes, c.words, c.form, c.sing].some((v) => v !== undefined), "Give notes, words, form or sing.")
  .refine(
    (c) => (c.notes === undefined && c.words === undefined) || c.voices !== undefined,
    "notes and words need voices.",
  )
  .refine((c) => c.words === undefined || c.verse !== undefined, "words need a verse.");
export const changesetSchema = z
  .object({
    format: z.literal("utantill-changeset/2").optional(),
    song: text,
    revision: z.number().int().nonnegative(),
    changes: z.array(changeSchema).min(1).max(2000),
  })
  .strict();
export type Changeset = z.infer<typeof changesetSchema>;
export type Change = z.infer<typeof changeSchema>;

export const diffSchema = z.object({
  // Measure reference as in the dump, and its written index.
  bar: z.string(),
  m: z.number().int(),
  // Voice name, or "form" for the measure's marks.
  voice: z.string(),
  before: z.array(z.string()),
  after: z.array(z.string()),
});
export type BarDiff = z.infer<typeof diffSchema>;
export const planSchema = z.object({
  format: z.literal("utantill-plan/2"),
  source: z.string(),
  createdAt: z.string(),
  song: z.string(),
  title: z.string(),
  revision: z.number().int(),
  changeset: changesetSchema,
  changes: z.array(z.object({ why: z.string(), target: z.string() })),
  diff: z.array(diffSchema),
});
export type Plan = z.infer<typeof planSchema>;

// Bun, Node and browsers all provide it. The core compiles without DOM types.
declare function structuredClone<T>(value: T): T;

export class ChangesetError extends Error {}

export function readChangeset(input: unknown): Changeset {
  const parsed = changesetSchema.safeParse(input);
  if (!parsed.success)
    throw new ChangesetError(
      parsed.error.issues.map((i) => (i.path.length ? i.path.join(".") + ": " : "") + i.message).join("\n"),
    );
  return parsed.data;
}

function voicesFor(score: Score, voices: Change["voices"]) {
  const lines = voiceLines(score);
  const wanted =
    voices === "all" ? lines.filter((l) => !l.accompaniment).map((l) => l.voice.id) : [voices ?? []].flat();
  return wanted.map((name) => {
    const key = name.toLowerCase();
    const found = lines.filter((l) => l.voice.id.toLowerCase() === key || l.voice.name.toLowerCase() === key);
    if (found.length === 1) return found[0].voice;
    if (found.length > 1)
      throw new ChangesetError(`Voice “${name}” is ambiguous. Use an id: ${found.map((l) => l.voice.id).join(", ")}.`);
    throw new ChangesetError(`Unknown voice “${name}”. Voices: ${lines.map((l) => l.voice.name).join(", ")}.`);
  });
}

// Written measure indices for a bar range such as 9, "9-12", "12a" or "#14-#15".
function measuresFor(score: Score, value: string | number) {
  const raw = String(value).trim();
  const match = /^(\S+?)(?:\s*[-–]\s*(\S+))?$/.exec(raw);
  if (!match) throw new ChangesetError(`Cannot read bars “${raw}”.`);
  const find = (ref: string) => {
    if (/^#\d+$/.test(ref)) {
      const m = Number(ref.slice(1)) - 1;
      if (!score.measures[m])
        throw new ChangesetError(`No bar ${ref}; the score has ${score.measures.length} written bars.`);
      return m;
    }
    const found = score.measures.flatMap((x, m) => (x.label === ref ? [m] : []));
    if (!found.length) throw new ChangesetError(`No printed bar ${ref}.`);
    if (found.length > 1)
      throw new ChangesetError(
        `Printed bar ${ref} appears ${found.length} times (${found.map((m) => "#" + (m + 1)).join(", ")}). Use the #number from the dump.`,
      );
    return found[0];
  };
  const from = find(match[1]),
    to = find(match[2] ?? match[1]);
  if (to < from) throw new ChangesetError(`Bars ${raw} run backwards.`);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const segments = (value: string) => value.split("|").map((s) => s.trim());

function applyNotes(score: Score, voice: Voice, measures: number[], value: string, fresh: () => string) {
  const parts = segments(value);
  if (parts.length !== measures.length)
    throw new ChangesetError(
      `${voice.name}: the notes have ${parts.length} bar(s) between | but the change covers ${measures.length}.`,
    );
  const covered = new Set(measures);
  const old = new Map(voice.notes.filter((n) => covered.has(n.m)).map((n) => [n.m + ":" + n.offset, n]));
  const keys = activeKeys(score);
  const made: Note[] = [];
  measures.forEach((m, i) => {
    const where = `${voice.name}, bar ${measureRef(score, m)}`;
    const spell = notation(keys[m]).spell;
    let cursor = 0;
    for (const item of parts[i].match(/\[[^\]]*\]\/\S+|\S+/g) ?? []) {
      const tie = item.length > 1 && item.endsWith("~");
      const body = tie ? item.slice(0, -1) : item;
      const slash = body.indexOf("/");
      const head = body.slice(0, slash);
      const duration = parseDuration(body.slice(slash + 1));
      if (slash < 1 || !duration)
        throw new ChangesetError(`${where}: cannot read “${item}”. Write pitch/duration, e.g. E4/q.`);
      if (head === "r") {
        if (tie) throw new ChangesetError(`${where}: a rest cannot be tied.`);
      } else {
        const pitches = parsePitches(head);
        if (!pitches)
          throw new ChangesetError(`${where}: cannot read pitch “${head}”. Use names like C4, F#3, Bb4 or [C4 E4].`);
        const before = old.get(m + ":" + cursor);
        const main = pitches[0];
        const plain = spell({ ...legacyPitch(main), explicit: false }).name !== nameOf(main);
        made.push({
          id: before?.id ?? fresh(),
          m,
          offset: cursor,
          duration,
          pitches,
          ...(tie ? { tie: true } : {}),
          ...(before?.lyrics ? { lyrics: before.lyrics } : {}),
          ...(before?.cents && midiOf(before.pitches[0]) === midiOf(main) ? { cents: before.cents } : {}),
          ...(plain ? { explicit: true } : {}),
        });
      }
      cursor += duration;
    }
    const length = score.measures[m].length;
    if (cursor !== length)
      throw new ChangesetError(
        `${where}: the bar adds up to ${formatDuration(cursor)} but should be ${formatDuration(length)}.`,
      );
  });
  voice.notes = [...voice.notes.filter((n) => !covered.has(n.m)), ...made].sort(
    (a, b) => a.m - b.m || a.offset - b.offset,
  );
}

function applyWords(score: Score, voice: Voice, measures: number[], verse: number, value: string) {
  const v = String(verse);
  const parts = value.includes("|") ? segments(value) : [value];
  if (parts.length > 1 && parts.length !== measures.length)
    throw new ChangesetError(
      `${voice.name}: the words have ${parts.length} bar(s) between | but the change covers ${measures.length}.`,
    );
  const by = notesByMeasure(score, voice);
  const groups = parts.length > 1 ? measures.map((m) => by[m]) : [measures.flatMap((m) => by[m])];
  const words = parts.map(parseWords);
  groups.forEach((notes, i) => {
    if (notes.length !== words[i].length) {
      const where = parts.length > 1 ? "bar " + measureRef(score, measures[i]) : "the change";
      throw new ChangesetError(
        `${voice.name}: ${where} has ${notes.length} note(s) but ${words[i].length} word token(s). Use _ for a note without a syllable.`,
      );
    }
  });
  const targets = groups.flat();
  const tokens = words.flat();
  if (!targets.length) return;
  const first = voice.notes.indexOf(targets[0]);
  // Whether the syllable before this one continues its word.
  const sung = (n: Note) => n.lyrics?.[v];
  let open = false;
  for (let i = first - 1; i >= 0; i--) {
    const s = sung(voice.notes[i]);
    if (s) {
      open = s.syllabic === "begin" || s.syllabic === "middle";
      break;
    }
  }
  targets.forEach((n, i) => {
    const t = tokens[i];
    const lyrics = { ...n.lyrics };
    if (t) {
      lyrics[v] = {
        text: t.text,
        syllabic: open ? (t.continues ? "middle" : "end") : t.continues ? "begin" : "single",
        ...(t.extend ? { extend: true } : {}),
      };
      open = t.continues;
    } else delete lyrics[v];
    if (Object.keys(lyrics).length) n.lyrics = lyrics;
    else delete n.lyrics;
  });
  // Keep the next syllable after the change consistent with the last one in it.
  const after = voice.notes.slice(voice.notes.indexOf(targets.at(-1)!) + 1).find(sung);
  const s = after && sung(after);
  if (s) {
    const continues = s.syllabic === "begin" || s.syllabic === "middle";
    s.syllabic = open ? (continues ? "middle" : "end") : continues ? "begin" : "single";
  }
}

function applyForm(score: Score, measures: number[], form: NonNullable<Change["form"]>) {
  for (const m of measures) {
    const target = score.measures[m] as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(form)) {
      if (value === false || value === null) delete target[key];
      else if (value !== undefined) target[key] = value;
    }
  }
}

function applySing(score: Score, measures: number[], sing: NonNullable<Change["sing"]>) {
  const covered = new Set(measures);
  const map = [
    ...(score.verseMap ?? []).filter((v) => !covered.has(v.m)),
    ...measures.flatMap((m) => sing.map((s) => ({ m, ...s }))),
  ];
  if (map.length) score.verseMap = map.sort((a, b) => a.m - b.m || a.pass - b.pass);
  else delete score.verseMap;
}

export function describe(change: Change) {
  const voices =
    change.voices === undefined
      ? ""
      : (change.voices === "all" ? "all voices" : [change.voices].flat().join(", ")) + " · ";
  const kinds = [
    change.notes !== undefined && "notes",
    change.words !== undefined && "words v" + change.verse,
    change.form && "form",
    change.sing && "verse passes",
  ].filter(Boolean);
  return `${voices}bars ${change.bars} · ${kinds.join(" + ")}`;
}

// Applies a changeset to a written score and returns the corrected copy with
// one description per change. Throws ChangesetError with the change number
// and a hint when a change cannot be applied or the result is invalid.
export function applyChangeset(score: Score, input: Changeset): { score: Score; changes: string[] } {
  const changeset = readChangeset(input);
  const next = structuredClone(score);
  const ids = new Set(next.parts.flatMap((p) => p.voices.flatMap((v) => v.notes.map((n) => n.id))));
  let counter = 0;
  const fresh = () => {
    let id;
    do id = "c" + ++counter;
    while (ids.has(id));
    ids.add(id);
    return id;
  };
  const changes = changeset.changes.map((change, index) => {
    try {
      const measures = measuresFor(next, change.bars);
      for (const voice of change.notes !== undefined || change.words !== undefined
        ? voicesFor(next, change.voices)
        : []) {
        if (change.notes !== undefined) applyNotes(next, voice, measures, change.notes, fresh);
        if (change.words !== undefined) applyWords(next, voice, measures, change.verse!, change.words);
      }
      if (change.form) applyForm(next, measures, change.form);
      if (change.sing) applySing(next, measures, change.sing);
      return describe(change) + ": " + change.why;
    } catch (err) {
      if (err instanceof ChangesetError)
        throw new ChangesetError(`Change ${index + 1} (${describe(change)}): ${err.message}`);
      throw err;
    }
  });
  const problem = scoreProblem(next);
  if (problem) throw new ChangesetError("The corrected score is invalid: " + problem);
  return { score: next, changes };
}

// Every voice line and form line that differs between two versions of a
// score with the same measures.
export function diffScores(before: Score, after: Score): BarDiff[] {
  const marks = (s: Score, m: number) => {
    const sing = (s.verseMap ?? []).filter((v) => v.m === m).map((v) => `pass ${v.pass} sings v${v.verse}`);
    return [[...measureMarks(s, m), ...sing].join(" · ")].filter(Boolean);
  };
  const out: BarDiff[] = [];
  const old = voiceLines(before);
  const lines = voiceLines(after).map((line) => {
    const was = old.find((l) => l.voice.id === line.voice.id);
    return { line, a: was ? notesByMeasure(before, was.voice) : [], b: notesByMeasure(after, line.voice) };
  });
  after.measures.forEach((measure, m) => {
    const bar = measureRef(after, m);
    const form = [marks(before, m), marks(after, m)];
    if (JSON.stringify(form[0]) !== JSON.stringify(form[1]))
      out.push({ bar, m, voice: "form", before: form[0], after: form[1] });
    for (const { line, a, b } of lines) {
      const was = tokenLines(measureTokens(before.measures[m] ?? measure, a[m] ?? []));
      const now = tokenLines(measureTokens(measure, b[m]));
      if (JSON.stringify(was) !== JSON.stringify(now))
        out.push({ bar, m, voice: line.voice.name, before: was, after: now });
    }
  });
  return out;
}

export function buildPlan(score: Score, meta: { id: string; revision: number }, input: unknown, source: string): Plan {
  const changeset = readChangeset(input);
  if (changeset.song !== meta.id)
    throw new ChangesetError(`The changeset is for song ${changeset.song}, not ${meta.id}.`);
  if (changeset.revision !== meta.revision)
    throw new ChangesetError(
      `The changeset was written against revision ${changeset.revision}, but the song is at revision ${meta.revision}. Dump it again and check the changes.`,
    );
  const result = applyChangeset(score, changeset);
  return {
    format: "utantill-plan/2",
    source,
    createdAt: new Date().toISOString(),
    song: meta.id,
    title: score.title,
    revision: meta.revision,
    changeset,
    changes: changeset.changes.map((c) => ({ why: c.why, target: describe(c) })),
    diff: diffScores(score, result.score),
  };
}
