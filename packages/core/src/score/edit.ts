import { notation, type KeySignature } from "../keySignature";
import { midiOf, steps, type Pitch } from "./pitch";
import { quarters, measureTicks } from "./ticks";
import {
  SCHEMA_VERSION,
  type Clef,
  type Measure,
  type Note,
  type Part,
  type Score,
  type Syllable,
  type TimeSignature,
  type Voice,
} from "./types";
import { isAttack, activeKeys, activeTimes, writtenStarts } from "./unroll";

// Pure edits of the written score. Each returns a new score and shares
// untouched measures, parts and notes with the old one, so undo can keep
// snapshots. Check the result with scoreProblem before accepting it.
// A position is a written measure index and a tick offset within it.
export type At = { m: number; offset: number };

export class EditError extends Error {}

// ---------------------------------------------------------------- lookup

export function findVoice(score: Score, voiceId: string) {
  for (const part of score.parts) {
    const voice = part.voices.find((v) => v.id === voiceId);
    if (voice) return { part, voice };
  }
  throw new EditError("Unknown voice " + voiceId);
}
export const allVoices = (score: Score) => score.parts.flatMap((part) => part.voices.map((voice) => ({ part, voice })));

const same = (a: At, b: At) => a.m === b.m && a.offset === b.offset;
export const noteAt = (voice: Voice, at: At) => voice.notes.find((n) => same(n, at));
// The note sounding at a position, including one that started earlier.
export const soundingAt = (voice: Voice, at: At) =>
  voice.notes.find((n) => n.m === at.m && n.offset <= at.offset && n.offset + n.duration > at.offset);

export function absolute(score: Score, at: At, starts = writtenStarts(score)) {
  return starts[at.m] + at.offset;
}
export function positionOf(score: Score, tick: number, starts = writtenStarts(score)): At {
  let m = 0;
  while (m < score.measures.length - 1 && starts[m + 1] <= tick) m++;
  return { m, offset: tick - starts[m] };
}

// Notes that start a sound: not the continuation of a tie.
export const attacks = (voice: Voice, verse?: number) => voice.notes.filter((_, i) => isAttack(voice.notes, i, verse));

// The note and the notes tied on from it.
function chain(notes: Note[], i: number) {
  let end = i;
  while (notes[end]?.tie && notes[end + 1]) end++;
  return notes.slice(i, end + 1);
}
// From the start of the tie containing note i to its end.
function wholeTie(notes: Note[], i: number) {
  let start = i;
  while (start > 0 && notes[start - 1].tie) start--;
  return chain(notes, start);
}

// Ids unique across measures, parts, voices and notes.
export function idMaker(score: Score) {
  const used = new Set<string>();
  for (const m of score.measures) used.add(m.id);
  for (const p of score.parts) {
    used.add(p.id);
    for (const v of p.voices) {
      used.add(v.id);
      for (const n of v.notes) used.add(n.id);
    }
  }
  const counters = new Map<string, number>();
  return (prefix: string) => {
    let k = counters.get(prefix) ?? 1;
    while (used.has(prefix + k)) k++;
    counters.set(prefix, k + 1);
    used.add(prefix + k);
    return prefix + k;
  };
}

function uniqueName(score: Score, stem: string) {
  const names = new Set(allVoices(score).flatMap(({ part, voice }) => [part.name, voice.name]));
  if (!names.has(stem)) return stem;
  let k = 2;
  const base = stem.slice(0, 44);
  while (names.has(base + " " + k)) k++;
  return base + " " + k;
}

// ---------------------------------------------------------------- updates

function mapVoice(score: Score, voiceId: string, fn: (voice: Voice, part: Part) => Voice): Score {
  findVoice(score, voiceId);
  return {
    ...score,
    parts: score.parts.map((p) =>
      p.voices.some((v) => v.id === voiceId)
        ? { ...p, voices: p.voices.map((v) => (v.id === voiceId ? fn(v, p) : v)) }
        : p,
    ),
  };
}
function mapPart(score: Score, partId: string, fn: (part: Part) => Part): Score {
  if (!score.parts.some((p) => p.id === partId)) throw new EditError("Unknown part " + partId);
  return { ...score, parts: score.parts.map((p) => (p.id === partId ? fn(p) : p)) };
}
// Sorts and drops ties that no longer join contiguous notes of the same pitch.
function tidy(score: Score, notes: Note[], starts = writtenStarts(score)) {
  const sorted = notes.slice().sort((a, b) => a.m - b.m || a.offset - b.offset);
  return sorted.map((n, i) => {
    const next = sorted[i + 1];
    const joins =
      next &&
      starts[n.m] + n.offset + n.duration === starts[next.m] + next.offset &&
      midiOf(next.pitches[0]) === midiOf(n.pitches[0]);
    if (!n.tie || joins) return n;
    const { tie: _, ...rest } = n;
    return rest;
  });
}
function setNotes(score: Score, voiceId: string, fn: (notes: Note[], starts: number[]) => Note[]) {
  const starts = writtenStarts(score);
  return mapVoice(score, voiceId, (v) => ({ ...v, notes: tidy(score, fn(v.notes, starts), starts) }));
}
function indexOf(voice: Voice, noteId: string) {
  const i = voice.notes.findIndex((n) => n.id === noteId);
  if (i < 0) throw new EditError("Unknown note " + noteId);
  return i;
}

function resized(n: Note, duration: number): Note {
  const value = quarters(duration) * 1.5;
  const { written: _, ...rest } = n;
  return {
    ...rest,
    duration,
    ...([2, 1, 0.5, 0.25, 0.125].includes(value) ? { written: { value, actual: 3, normal: 2 } } : {}),
  };
}
// Pieces covering [from, to), split at barlines and tied together. The first
// piece keeps the template's id and lyrics.
function pieces(template: Note, from: number, to: number, starts: number[], id: () => string): Note[] {
  const out: Note[] = [];
  const { lyrics, tie: _, ...rest } = template;
  for (let t = from; t < to;) {
    let m = 0;
    while (starts[m + 1] <= t) m++;
    const stop = Math.min(to, starts[m + 1]);
    out.push({
      ...resized(rest, stop - t),
      id: out.length ? id() : template.id,
      m,
      offset: t - starts[m],
      ...(!out.length && lyrics ? { lyrics } : {}),
      ...(stop < to ? { tie: true } : {}),
    });
    t = stop;
  }
  return out;
}
const span = (n: Note, starts: number[]) => [starts[n.m] + n.offset, starts[n.m] + n.offset + n.duration];
// Removes notes starting within [from, to) and shortens one sounding into it.
function clear(notes: Note[], from: number, to: number, starts: number[]) {
  return notes.flatMap((n) => {
    const [a, b] = span(n, starts);
    if (a >= from && a < to) return [];
    if (a < from && b > from) return [resized(n, from - a)];
    return [n];
  });
}

// ---------------------------------------------------------------- pitch

const natural = [0, 2, 4, 5, 7, 9, 11];
// Spells a MIDI number in a key: diatonic if possible, otherwise natural,
// then sharp in sharp keys and C, flat in flat keys.
export function spell(midi: number, key: KeySignature): Pitch {
  const { alterations } = notation(key);
  const options = [
    (d: number) => alterations[d],
    () => 0,
    () => (key.fifths < 0 ? -1 : 1),
    () => (key.fifths < 0 ? 1 : -1),
  ];
  for (const alter of options)
    for (let d = 0; d < 7; d++) {
      const a = alter(d);
      if ((((natural[d] + a - midi) % 12) + 12) % 12 === 0)
        return { step: steps[d], alter: a, octave: (midi - natural[d] - a) / 12 - 1 };
    }
  throw new EditError("Cannot spell " + midi);
}

// Middle line of each clef as a diatonic line (octave * 7 + step).
export const middleLine: Record<Clef, number> = { treble: 34, treble8: 27, bass: 22 };

// The letter in the key, in the octave nearest the reference line.
export function letterPitch(letter: string, key: KeySignature, reference: number): Pitch {
  const degree = "CDEFGAB".indexOf(letter.toUpperCase());
  if (degree < 0) throw new EditError("Not a note letter: " + letter);
  const line = Math.round((reference - degree) / 7) * 7 + degree;
  return { step: steps[degree], alter: notation(key).alterations[degree], octave: Math.floor(line / 7) };
}

// Sets the main pitch of a note and of every note tied with it.
export function setPitch(score: Score, voiceId: string, noteId: string, pitch: Pitch, explicit = false): Score {
  const { voice } = findVoice(score, voiceId);
  const tied = new Set(wholeTie(voice.notes, indexOf(voice, noteId)).map((n) => n.id));
  return setNotes(score, voiceId, (notes) =>
    notes.map((n) => {
      if (!tied.has(n.id)) return n;
      const { explicit: _, ...rest } = n;
      return { ...rest, pitches: [pitch, ...n.pitches.slice(1)], ...(explicit ? { explicit: true } : {}) };
    }),
  );
}
// Moves a note by semitones and respells it in the key.
export function transpose(score: Score, voiceId: string, noteId: string, semitones: number): Score {
  const { voice } = findVoice(score, voiceId);
  const n = voice.notes[indexOf(voice, noteId)];
  const midi = midiOf(n.pitches[0]) + semitones;
  if (midi < 12 || midi > 119) return score;
  return setPitch(score, voiceId, noteId, spell(midi, activeKeys(score)[n.m]));
}
export function patchNote(
  score: Score,
  voiceId: string,
  noteId: string,
  patch: Partial<Pick<Note, "cents" | "explicit">>,
): Score {
  return setNotes(score, voiceId, (notes) => notes.map((n) => (n.id === noteId ? strip({ ...n, ...patch }) : n)));
}
// Drops keys set to undefined, zero cents and false flags.
function strip<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([k, v]) => v !== undefined && v !== false && !(k === "cents" && v === 0)),
  ) as T;
}

// ---------------------------------------------------------------- rhythm

// Changes the length of a note with its tied continuation. A note longer than
// its measure continues as tied notes; following notes it covers are removed
// and time it gives up becomes a rest.
export function setDuration(score: Score, voiceId: string, noteId: string, duration: number): Score {
  if (!Number.isInteger(duration) || duration <= 0) throw new EditError("Choose a positive length.");
  const { voice } = findVoice(score, voiceId);
  const i = indexOf(voice, noteId);
  const removed = new Set(chain(voice.notes, i).map((n) => n.id));
  const id = idMaker(score);
  return setNotes(score, voiceId, (notes, starts) => {
    const [from] = span(notes[i], starts);
    const to = Math.min(from + duration, starts.at(-1)!);
    const rest = clear(
      notes.filter((n) => !removed.has(n.id)),
      from,
      to,
      starts,
    );
    return [...rest, ...pieces(notes[i], from, to, starts, () => id("n"))];
  });
}
// Writes a note into a rest. It stops at the next note or the end of the score.
export function enterNote(score: Score, voiceId: string, at: At, duration: number, pitch: Pitch): Score {
  const { voice } = findVoice(score, voiceId);
  if (soundingAt(voice, at)) throw new EditError("There is already a note here.");
  const id = idMaker(score);
  return setNotes(score, voiceId, (notes, starts) => {
    const from = starts[at.m] + at.offset;
    const next = Math.min(...notes.map((n) => span(n, starts)[0]).filter((t) => t > from), starts.at(-1)!);
    const to = Math.min(from + duration, next);
    const template: Note = { id: id("n"), m: at.m, offset: at.offset, duration: to - from, pitches: [pitch] };
    return [...notes, ...pieces(template, from, to, starts, () => id("n"))];
  });
}
// Divides a note into two attacks of half its length.
export function splitNote(score: Score, voiceId: string, noteId: string): Score {
  const { voice } = findVoice(score, voiceId);
  const n = voice.notes[indexOf(voice, noteId)];
  const half = Math.floor(n.duration / 2);
  if (half < 1) return score;
  const { lyrics: _, tie, ...rest } = n;
  const first = resized(n, half);
  delete first.tie;
  const second: Note = {
    ...resized(rest, n.duration - half),
    id: idMaker(score)("n"),
    offset: n.offset + half,
    ...(tie ? { tie } : {}),
  };
  return setNotes(score, voiceId, (notes) => notes.flatMap((x) => (x.id === noteId ? [first, second] : [x])));
}
// Removes a note and its tied continuation, leaving a rest.
export function removeNote(score: Score, voiceId: string, noteId: string): Score {
  const { voice } = findVoice(score, voiceId);
  const removed = new Set(chain(voice.notes, indexOf(voice, noteId)).map((n) => n.id));
  return setNotes(score, voiceId, (notes) => notes.filter((n) => !removed.has(n.id)));
}

// ---------------------------------------------------------------- lyrics

// Verse numbers in use, at least verse 1.
export function verses(score: Score) {
  const found = new Set([1]);
  for (const { voice } of allVoices(score))
    for (const n of voice.notes) for (const v of Object.keys(n.lyrics ?? {})) found.add(+v);
  for (const v of score.verseMap ?? []) found.add(v.verse);
  return [...found].sort((a, b) => a - b);
}

const continues = (s?: Syllable) => s?.syllabic === "begin" || s?.syllabic === "middle";
// Text as typed: "Hal-" continues into the next syllable, "jah_" holds the vowel.
export const syllableText = (s?: Syllable) => (s ? s.text + (continues(s) ? "-" : "") + (s.extend ? "_" : "") : "");

function parseSyllable(word: string): Syllable | undefined {
  let text = word.trim();
  const extend = text.endsWith("_");
  text = text.replace(/_+$/, "");
  const hyphen = text.endsWith("-");
  text = text.replace(/-+$/, "").trim();
  if (!text) return undefined;
  return { text, syllabic: hyphen ? "begin" : "single", ...(extend ? { extend: true } : {}) };
}

type Lyrics = NonNullable<Note["lyrics"]>;
function withSyllable(n: Note, verse: number, s: Syllable | undefined): Note {
  const lyrics: Lyrics = { ...n.lyrics };
  if (s) lyrics[verse] = s;
  else delete lyrics[verse];
  const { lyrics: _, ...rest } = n;
  return Object.keys(lyrics).length ? { ...rest, lyrics } : rest;
}
// Recomputes begin, middle and end from the hyphens of one verse.
function hyphenate(notes: Note[], verse: number) {
  let before = false;
  return notes.map((n) => {
    const s = n.lyrics?.[verse];
    if (!s) return n;
    const on = continues(s);
    const syllabic: Syllable["syllabic"] = on ? (before ? "middle" : "begin") : before ? "end" : "single";
    before = on;
    return syllabic === s.syllabic ? n : withSyllable(n, verse, { ...s, syllabic });
  });
}
// Rewrites the syllables of one verse on the attacks of a voice.
function relyric(
  score: Score,
  voiceId: string,
  verse: number,
  fn: (syllables: (Syllable | undefined)[], attackIds: string[]) => (Syllable | undefined)[],
) {
  return setNotes(score, voiceId, (notes) => {
    const ids = notes.filter((_, i) => isAttack(notes, i, verse)).map((n) => n.id);
    const before = ids.map((id) => notes.find((n) => n.id === id)!.lyrics?.[verse]);
    const after = new Map(fn(before, ids).map((s, i) => [ids[i], s]));
    return hyphenate(
      notes.map((n) =>
        after.has(n.id) && after.get(n.id) !== n.lyrics?.[verse] ? withSyllable(n, verse, after.get(n.id)) : n,
      ),
      verse,
    );
  });
}
function attackIndex(score: Score, voiceId: string, noteId: string, verse: number) {
  const { voice } = findVoice(score, voiceId);
  const k = attacks(voice, verse).findIndex((n) => n.id === noteId);
  if (k < 0) throw new EditError("Lyrics belong on the first note of a tie.");
  return k;
}

// Sets one syllable from typed text. "_" alone holds the previous syllable.
export function setLyric(score: Score, voiceId: string, noteId: string, verse: number, text: string): Score {
  const k = attackIndex(score, voiceId, noteId, verse);
  return relyric(score, voiceId, verse, (s) => place(s, k, [text]));
}
function place(syllables: (Syllable | undefined)[], k: number, words: string[]) {
  const out = syllables.slice();
  words.forEach((word, i) => {
    if (word.trim() === "_") {
      out[k + i] = undefined;
      for (let j = k + i - 1; j >= 0; j--)
        if (out[j]) {
          out[j] = { ...out[j]!, extend: true };
          break;
        }
    } else out[k + i] = parseSyllable(word);
  });
  return out;
}

// Paste one syllable per attack. Hyphens stay with the preceding syllable.
export function underlay(text: string) {
  return text
    .trim()
    .replace(/-(?=\S)/gu, "- ")
    .split(/\s+/u)
    .filter(Boolean);
}
export function pasteLyrics(score: Score, voiceId: string, noteId: string, verse: number, text: string): Score {
  const words = underlay(text);
  const k = attackIndex(score, voiceId, noteId, verse);
  const { voice } = findVoice(score, voiceId);
  if (k + words.length > attacks(voice, verse).length)
    throw new EditError("The pasted lyrics run past the end of this voice.");
  return relyric(score, voiceId, verse, (s) => place(s, k, words));
}
// Moves the syllables from this attack on one attack earlier (-1) or later (1).
// Earlier drops this attack's syllable; later drops the last one.
export function shiftLyrics(score: Score, voiceId: string, noteId: string, verse: number, direction: -1 | 1): Score {
  const k = attackIndex(score, voiceId, noteId, verse);
  return relyric(score, voiceId, verse, (s) =>
    s.map((x, i) => (i < k ? x : i === k && direction > 0 ? undefined : s[i - direction])),
  );
}
// Copies syllables of a verse to blank attacks that start together with an
// attack of the source voice.
export function fillLyrics(score: Score, voiceId: string, sourceId: string, verse: number): Score {
  const starts = writtenStarts(score);
  const source = new Map(
    attacks(findVoice(score, sourceId).voice, verse)
      .filter((n) => n.lyrics?.[verse])
      .map((n) => [starts[n.m] + n.offset, n.lyrics![verse]]),
  );
  const { voice } = findVoice(score, voiceId);
  const at = attacks(voice, verse).map((n) => starts[n.m] + n.offset);
  return relyric(score, voiceId, verse, (s) => s.map((x, i) => x ?? source.get(at[i])));
}

// ---------------------------------------------------------------- voices

// A new empty divisi voice in a part.
export function addVoice(score: Score, partId: string): { score: Score; id: string } {
  const id = idMaker(score)(partId + "V");
  const part = score.parts.find((p) => p.id === partId);
  const name = uniqueName(score, (part?.name ?? "Voice").slice(0, 40) + " div.");
  return { id, score: mapPart(score, partId, (p) => ({ ...p, voices: [...p.voices, { id, name, notes: [] }] })) };
}
// Copies a voice to a new part after its own, without chord tones.
export function duplicateVoice(score: Score, voiceId: string): { score: Score; id: string } {
  const { part, voice } = findVoice(score, voiceId);
  const make = idMaker(score);
  const partId = make("P");
  const id = make(partId + "V");
  const name = uniqueName(score, voice.name);
  const copy: Part = {
    ...part,
    id: partId,
    name,
    voices: [{ id, name, notes: voice.notes.map((n) => ({ ...n, id: make("n"), pitches: [n.pitches[0]] })) }],
  };
  const at = score.parts.indexOf(part) + 1;
  return { id, score: { ...score, parts: [...score.parts.slice(0, at), copy, ...score.parts.slice(at)] } };
}
// Removes a voice, and its part when it was the only one.
export function removeVoice(score: Score, voiceId: string): Score {
  const { part } = findVoice(score, voiceId);
  if (part.voices.length === 1) return { ...score, parts: score.parts.filter((p) => p !== part) };
  return mapPart(score, part.id, (p) => ({ ...p, voices: p.voices.filter((v) => v.id !== voiceId) }));
}
// Renaming the main voice renames its part too.
export function renameVoice(score: Score, voiceId: string, name: string): Score {
  const { part } = findVoice(score, voiceId);
  const main = part.voices[0].id === voiceId;
  return mapPart(score, part.id, (p) => ({
    ...p,
    ...(main ? { name } : {}),
    voices: p.voices.map((v) => (v.id === voiceId ? { ...v, name } : v)),
  }));
}
export function setClef(score: Score, partId: string, clef: Clef): Score {
  return mapPart(score, partId, (p) => ({ ...p, clef }));
}
export function setRole(score: Score, partId: string, role: Part["role"]): Score {
  return mapPart(score, partId, (p) => ({ ...p, role }));
}
// Moves the first chord tone of each note into a new divisi voice of the same
// part, with the same rhythm and lyrics.
export function extractDivisi(score: Score, voiceId: string): { score: Score; id: string } {
  const { part, voice } = findVoice(score, voiceId);
  if (!voice.notes.some((n) => n.pitches.length > 1))
    throw new EditError(voice.name + " has no chord tones to extract.");
  const make = idMaker(score);
  const id = make(part.id + "V");
  const name = uniqueName(score, voice.name.slice(0, 40) + " div.");
  const starts = writtenStarts(score);
  const split = voice.notes.flatMap((n) =>
    n.pitches.length > 1 ? [{ ...n, id: make("n"), pitches: [n.pitches[1]] }] : [],
  );
  const divisi: Voice = {
    id,
    name,
    notes: tidy(
      score,
      split.map((n) => strip({ ...n, explicit: undefined, cents: undefined })),
      starts,
    ),
  };
  const main: Voice = {
    ...voice,
    notes: voice.notes.map((n) =>
      n.pitches.length > 1 ? { ...n, pitches: [n.pitches[0], ...n.pitches.slice(2)] } : n,
    ),
  };
  return {
    id,
    score: mapPart(score, part.id, (p) => {
      const at = p.voices.indexOf(voice) + 1;
      return { ...p, voices: [...p.voices.slice(0, at - 1), main, divisi, ...p.voices.slice(at)] };
    }),
  };
}

// ---------------------------------------------------------------- measures

function mapMeasure(score: Score, m: number, fn: (measure: Measure) => Measure): Score {
  if (!score.measures[m]) throw new EditError("Unknown measure " + m);
  return { ...score, measures: score.measures.map((x, i) => (i === m ? fn(x) : x)) };
}

// A key from measure m on, or none to continue in the previous key. Pitches
// stay as written.
export function setKey(score: Score, m: number, key?: KeySignature): Score {
  if (!m && !key) throw new EditError("The first measure needs a key.");
  const previous = m ? activeKeys(score)[m - 1] : undefined;
  const keep = key && !(previous && previous.fifths === key.fifths && previous.mode === key.mode);
  return mapMeasure(score, m, (x) => strip({ ...x, key: keep ? key : undefined }));
}
// A time signature from measure m on, or none to continue the previous one.
// Full measures take the new length; pickups and split bars keep theirs.
export function setTime(score: Score, m: number, time?: TimeSignature): Score {
  if (!m && !time) throw new EditError("The first measure needs a time signature.");
  const before = activeTimes(score);
  const next = mapMeasure(score, m, (x) => strip({ ...x, time }));
  const after = activeTimes(next);
  return {
    ...next,
    measures: next.measures.map((x, i) =>
      x.length === measureTicks(before[i]) && measureTicks(after[i]) !== x.length
        ? { ...x, length: measureTicks(after[i]) }
        : x,
    ),
  };
}

// Repeats, endings, jumps and labels. Undefined or false removes a mark.
export type Marks = Partial<
  Pick<Measure, "label" | "repeatStart" | "repeatEnd" | "ending" | "segno" | "coda" | "toCoda" | "fine" | "jump">
>;
export function setMarks(score: Score, m: number, marks: Marks): Score {
  return mapMeasure(score, m, (x) =>
    strip({ ...x, ...marks, ...(marks.ending?.length === 0 ? { ending: undefined } : {}) }),
  );
}

// Sing `verse` on the `pass`th time measure m is played, or remove the override.
export function setVerseOverride(score: Score, m: number, pass: number, verse?: number): Score {
  const rest = (score.verseMap ?? []).filter((v) => v.m !== m || v.pass !== pass);
  const verseMap =
    verse && verse !== pass ? [...rest, { m, pass, verse }].sort((a, b) => a.m - b.m || a.pass - b.pass) : rest;
  const { verseMap: _, ...out } = score;
  return verseMap.length ? { ...out, verseMap } : out;
}

// A metronome mark, or a rit./accel. reaching bpm after `ramp` ticks. "a tempo"
// is a mark at the base bpm. Undefined removes the mark at this position.
export function setTempo(score: Score, at: At, mark?: { bpm: number; ramp?: number }): Score {
  const rest = score.tempos.filter((t) => !same(t, at));
  if (!mark) return { ...score, tempos: rest };
  const added = { m: at.m, offset: at.offset, bpm: mark.bpm, ...(mark.ramp ? { ramp: mark.ramp } : {}) };
  return { ...score, tempos: [...rest, added].sort((a, b) => a.m - b.m || a.offset - b.offset) };
}

export type Meta = Partial<Pick<Score, "title" | "composer" | "lyricist" | "arranger" | "bpm" | "throughs">>;
export function setMeta(score: Score, meta: Meta): Score {
  return strip({ ...score, ...meta });
}

const voicings = {
  SATB: [
    ["Soprano", "treble"],
    ["Alto", "treble"],
    ["Tenor", "treble8"],
    ["Bass", "bass"],
  ],
  TTBB: [
    ["Tenor 1", "treble8"],
    ["Tenor 2", "treble8"],
    ["Bass 1", "bass"],
    ["Bass 2", "bass"],
  ],
} as const;
export function blankScore(measures: number, time: TimeSignature, voicing: "SATB" | "TTBB"): Score {
  const length = measureTicks(time);
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Untitled",
    composer: "",
    bpm: 88,
    throughs: 1,
    tempos: [],
    measures: Array.from({ length: measures }, (_, i) => ({
      id: "m" + (i + 1),
      label: String(i + 1),
      length,
      ...(i ? {} : { time, key: { fifths: 0, mode: "major" as const } }),
    })),
    parts: voicings[voicing].map(([name, clef], i) => ({
      id: "P" + (i + 1),
      name,
      role: "voice",
      clef,
      voices: [{ id: `P${i + 1}V1`, name, notes: [] }],
    })),
  };
}
