import type { KeySignature } from "../keySignature";
import type { AssetCheck, Song, VoiceNote } from "../music";
import type { TempoChange } from "../tempo";
import { legacyPitch, midiOf } from "./pitch";
import { quarters } from "./ticks";
import type { Part, StaffMark, Voice, Written, Clef, Measure, Note, Score, Syllable, TimeSignature } from "./types";

// The time signature and key in force in each written measure.
export function activeTimes(score: Score): TimeSignature[] {
  let time = score.measures[0].time ?? { beats: 4, unit: 4 };
  return score.measures.map((m) => (time = m.time ?? time));
}
export function activeKeys(score: Score): KeySignature[] {
  let key: KeySignature = score.measures[0].key ?? { fifths: 0, mode: "major" };
  return score.measures.map((m) => (key = m.key ?? key));
}
// Tick at which each written measure starts, plus the end.
export function writtenStarts(score: Score) {
  const starts = [0];
  for (const m of score.measures) starts.push(starts.at(-1)! + m.length);
  return starts;
}

export type Played = { m: number; pass: number };

// The order measures are played in. A backward repeat sends the music back to
// the last forward repeat until its section has had all its passes, and a volta
// measure plays only in the passes it lists. After a D.C. or D.S. repeats are
// not taken again and endings play their last pass; the music stops at Fine or
// skips from "To coda" to the coda. `pass` counts how often the measure has
// been heard; a volta takes the pass of the measure before it.
export function playOrder(score: Score): Played[] {
  const measures = score.measures;
  const order: number[] = [];
  let repeatStart = 0,
    turn = 1,
    jumped: Measure["jump"] | undefined;
  // After a jump, a volta group plays its final ending, or the ending that
  // holds the Fine (or To coda) the jump is heading for.
  const passAfterJump = (i: number) => {
    let a = i,
      b = i;
    while (a > 0 && measures[a - 1].ending) a--;
    while (b + 1 < measures.length && measures[b + 1].ending) b++;
    const group = measures.slice(a, b + 1);
    const stop = group.find((m) => (jumped?.until === "fine" && m.fine) || (jumped?.until === "coda" && m.toCoda));
    return stop?.ending?.[0] ?? Math.max(...group.flatMap((m) => m.ending ?? []));
  };
  for (let i = 0; i < measures.length; i++) {
    if (order.length > 4000) throw new Error("The played score is longer than 4000 bars.");
    const m = measures[i];
    if (m.repeatStart && i !== repeatStart && !jumped) {
      repeatStart = i;
      turn = 1;
    }
    if (m.ending && !m.ending.includes(jumped ? passAfterJump(i) : turn)) continue;
    order.push(i);
    if (jumped?.until === "fine" && m.fine) break;
    if (jumped?.until === "coda" && m.toCoda) {
      const coda = measures.findIndex((x, k) => k > i && x.coda);
      if (coda < 0) break;
      i = coda - 1;
      jumped = { ...jumped, until: "end" };
      continue;
    }
    if (m.repeatEnd && !jumped) {
      if (turn < m.repeatEnd) {
        turn++;
        i = repeatStart - 1;
        continue;
      }
      repeatStart = i + 1;
      turn = 1;
    }
    if (m.jump && !jumped) {
      jumped = m.jump;
      const target =
        m.jump.to === "segno"
          ? Math.max(
              0,
              measures.findIndex((x) => x.segno),
            )
          : 0;
      i = target - 1;
    }
  }
  const once = order.length;
  for (let n = 1; n < score.throughs; n++) order.push(...order.slice(0, once));
  if (order.length > 4000) throw new Error("The played score is longer than 4000 bars.");
  const seen = new Map<number, number>();
  const result: Played[] = [];
  order.forEach((m, k) => {
    seen.set(m, (seen.get(m) ?? 0) + 1);
    const pass = measures[m].ending && k ? result[k - 1].pass : seen.get(m)!;
    result.push({ m, pass });
  });
  return result;
}

export const syllableWord = (s: Syllable | undefined) =>
  s ? s.text + (s.syllabic === "begin" || s.syllabic === "middle" ? "-" : "") : "";

export const clefNumber: Record<Clef, number> = { treble: 0, treble8: 2, bass: 3 };

// Resolve a clicked head back to the attack which sounds it. A written
// tie can be broken by a syllable in just one of the verses.
export function isAttack(notes: Note[], i: number, verse?: number) {
  return !notes[i - 1]?.tie || !!(verse && notes[i].lyrics?.[verse]?.text);
}
export function writtenAttack(notes: Note[], index: number, verse: number, head = 0) {
  while (index > 0) {
    const previous = notes[index - 1];
    const pitch = midiOf(notes[index].pitches[head]);
    const k = previous.pitches.findIndex((p) => midiOf(p) === pitch);
    if (
      k < 0 ||
      (previous.tie
        ? isAttack(notes, index, verse)
        : !previous.ties?.includes(k) || (!k && notes[index].lyrics?.[verse]?.text))
    )
      break;
    index--;
    head = k;
  }
  return notes[index];
}
export function playedAttack(track: PlayedNote[], index: number, head = 0) {
  while (index > 0 && track[index].tones?.[head]?.held) {
    const pitch = track[index].tones![head].midi;
    index--;
    head = track[index].tones!.findIndex((t) => t.midi === pitch);
  }
  return track[index];
}

export type NoteRef = { part: string; voice: string; note: string; m: number; verse: number };
export type PlayedNote = VoiceNote & {
  ref: NoteRef;
  extend?: boolean;
  written?: Written;
  ties?: number[];
  tones?: { midi: number; duration: number; held?: boolean }[];
  fragments?: { duration: number; written?: Written }[];
};
export type PlacedMark = StaffMark & { start: number; duration: number };
export function staffNotation(parts: Part[], order: { m: number }[], starts: number[]) {
  const voices = parts.flatMap((part) => part.voices.map((voice) => ({ voice, initial: part.clef })));
  const marks = voices.map(({ voice, initial }) => {
    const bars = new Map<number, StaffMark[]>();
    for (const mark of voice.marks ?? []) {
      const list = bars.get(mark.m) ?? [];
      list.push(mark);
      bars.set(mark.m, list);
    }
    const opened = new Map<string, PlacedMark>();
    const marks: PlacedMark[] = [];
    let clef: string = initial;
    const clefs = voice.marks?.filter((mark) => mark.kind === "clef") ?? [];
    order.forEach(({ m }, bar) => {
      if (bar && order[bar - 1].m + 1 !== m && clefs.length) {
        let target: string = initial;
        for (const change of clefs) if (change.m < m || (change.m === m && !change.offset)) target = change.value;
        if (clef !== target && !bars.get(m)?.some((mark) => mark.kind === "clef" && !mark.offset))
          marks.push({ m, offset: 0, kind: "clef", value: target, start: starts[bar], duration: 0 });
        clef = target;
      }
      for (const mark of bars.get(m) ?? []) {
        if (mark.kind === "clef") clef = mark.value;
        const start = starts[bar] + quarters(mark.offset);
        const placed = { ...mark, start, duration: 0 };
        marks.push(placed);
        if (mark.kind === "wedge" || mark.kind === "slur") {
          const key = mark.kind + mark.number;
          if (mark.value === "stop") {
            const first = opened.get(key);
            if (first) first.duration = start - first.start;
            opened.delete(key);
          } else if (mark.value !== "continue") opened.set(key, placed);
        }
      }
    });
    return marks;
  });
  const staffRests = voices.map(({ voice }) => {
    const bars = new Map<number, NonNullable<Voice["rests"]>>();
    for (const r of voice.rests ?? []) {
      const list = bars.get(r.m) ?? [];
      list.push(r);
      bars.set(r.m, list);
    }
    return order.flatMap(({ m }, bar) =>
      (bars.get(m) ?? []).map((r) => ({
        start: starts[bar] + quarters(r.offset),
        duration: quarters(r.duration),
        written: r.written,
      })),
    );
  });
  return { marks, staffRests };
}
export type Line = { voice: string; part: string; name: string; divisi: boolean };
// The played timeline in the shape practice, playback and scoring read.
export type Performance = Omit<Song, "tracks"> & {
  tracks: PlayedNote[][];
  verse?: number;
  marks?: PlacedMark[][];
  groups?: (number[] | undefined)[];
  staffRests?: ReturnType<typeof staffNotation>["staffRests"];
  lines: Line[];
  // Written measure ids, indexed like writtenBars values.
  measureIds: string[];
  accompaniment: PlayedNote[][];
};

export function verseFor(score: Score, played: Played) {
  return score.verseMap?.find((v) => v.m === played.m && v.pass === played.pass)?.verse ?? played.pass;
}

// The tempo changes as heard. Forward the tempo carries on, also past endings
// that are skipped and into the coda. When the music jumps back, it takes the
// tempo the target measure had the first time, so a rit. never slows the next
// verse. `boundaries` are the ticks where the played measures start.
function playedTempos(score: Score, order: Played[], boundaries: number[]): TempoChange[] {
  const changes: TempoChange[] = [];
  let before = score.bpm;
  const push = (change: TempoChange) => {
    before = changes.at(-1)?.bpm ?? score.bpm;
    changes.push(change);
  };
  const bpmAt = (tick: number) => {
    const last = changes.at(-1);
    if (!last) return score.bpm;
    if (tick >= last.end) return last.bpm;
    return Math.round(before + ((last.bpm - before) * (tick - last.start)) / (last.end - last.start));
  };
  // The tempo each measure had when first reached, with the rest of a ramp that was under way.
  const first = new Map<number, { bpm: number; ramp?: { length: number; bpm: number } }>();
  order.forEach(({ m }, bar) => {
    const origin = boundaries[bar];
    const marks = score.tempos.filter((t) => t.m === m).sort((a, b) => a.offset - b.offset);
    const last = changes.at(-1);
    const running = last && last.end > origin ? last : undefined;
    const target = first.get(m);
    if (!target) {
      first.set(m, {
        bpm: bpmAt(origin),
        ...(running ? { ramp: { length: running.end - origin, bpm: running.bpm } } : {}),
      });
    } else if (m <= order[bar - 1].m) {
      if (running) {
        running.bpm = bpmAt(origin);
        running.end = origin;
      }
      const marked = marks.some((t) => t.offset === 0 && !t.ramp);
      if (!marked && bpmAt(origin) !== target.bpm) push({ start: origin, end: origin, bpm: target.bpm });
      if (target.ramp) push({ start: origin, end: origin + target.ramp.length, bpm: target.ramp.bpm });
    }
    for (const t of marks) {
      const start = origin + t.offset;
      const last = changes.at(-1);
      // Only a ramp may start where another change does: from the tempo just set.
      if (last && (start < last.end || (start === last.start && !t.ramp))) continue;
      push({ start, end: start + (t.ramp ?? 0), bpm: t.bpm });
    }
  });
  const end = boundaries.at(-1)!;
  return changes.map((c) => ({ start: quarters(c.start), end: quarters(Math.min(c.end, end)), bpm: c.bpm }));
}

export function unroll(
  score: Score,
  meta: { id: string; revision: number; verse?: number; assets?: AssetCheck[] },
): Performance {
  const order = playOrder(score);
  const times = activeTimes(score);
  const keys = activeKeys(score);
  const boundaries = [0];
  for (const { m } of order) boundaries.push(boundaries.at(-1)! + score.measures[m].length);
  const verses = order.map((p) => meta.verse ?? verseFor(score, p));

  function lines(voices: { part: string; voice: string; notes: Note[] }[]) {
    return voices.map(({ part, voice, notes }) => {
      const byMeasure = score.measures.map(() => [] as number[]);
      notes.forEach((n, i) => byMeasure[n.m]?.push(i));
      // Verse numbers this voice sings in each written measure.
      const sungIn = score.measures.map(
        (_, m) => new Set(byMeasure[m].flatMap((i) => Object.keys(notes[i].lyrics ?? {}).map(Number))),
      );
      const lyric = (n: Note, verse: number) => {
        const own = n.lyrics ?? {};
        if (own[verse]) return own[verse];
        // Another note of this voice carries the verse here: this one is held.
        if (sungIn[n.m].has(verse)) return;
        const lowest = Object.keys(own)
          .map(Number)
          .sort((a, b) => a - b)[0];
        return own[lowest];
      };
      const track: PlayedNote[] = [];
      let previous: { index: number; played: PlayedNote } | undefined;
      order.forEach((played, bar) => {
        const origin = boundaries[bar];
        for (const i of byMeasure[played.m]) {
          const n = notes[i];
          const start = origin + n.offset;
          const syllable = lyric(n, verses[bar]);
          const word = syllableWord(syllable);
          const prior = previous && notes[previous.index];
          // A jump may bypass the written destination of a partial tie.
          if (
            previous?.played.ties &&
            (previous.index !== i - 1 || previous.played.start + previous.played.duration !== start)
          )
            delete previous.played.ties;
          // A tie joins the next written note unless this verse sings a syllable on it.
          if (
            prior?.tie &&
            previous!.index === i - 1 &&
            !word &&
            midiOf(prior.pitches[0]) === midiOf(n.pitches[0]) &&
            previous!.played.start + previous!.played.duration === start
          ) {
            const attack = previous!.played;
            (attack.fragments ??= [{ duration: quarters(attack.duration), written: attack.written }]).push({
              duration: quarters(n.duration),
              written: n.written,
            });
            if (n.ties) attack.ties = n.ties;
            previous!.played.duration += n.duration;
            previous = { index: i, played: previous!.played };
            continue;
          }
          const [main, ...extra] = n.pitches;
          const note: PlayedNote = {
            ...legacyPitch(main),
            ...(n.ties ? { ties: n.ties } : {}),
            ...(n.written ? { written: n.written } : {}),
            start,
            duration: n.duration,
            bar,
            word,
            ...(syllable?.extend ? { extend: true } : {}),
            cents: n.cents ?? 0,
            ...(n.explicit ? { explicit: true } : {}),
            ...(extra.length ? { extra: extra.map(legacyPitch) } : {}),
            ref: { part, voice, note: n.id, m: played.m, verse: verses[bar] },
          };
          track.push(note);
          previous = { index: i, played: note };
        }
      });
      if (previous?.played.ties) delete previous.played.ties;
      // Convert ticks to quarter notes once the timeline is complete.
      for (const n of track) {
        n.start = quarters(n.start);
        n.duration = quarters(n.duration);
      }
      // Walk backwards so a chain carries the entire remaining sustain on
      // each segment. A seek can then start in any segment of the chord.
      const tones = (n: PlayedNote): NonNullable<PlayedNote["tones"]> =>
        (n.tones ??= [n, ...(n.extra ?? [])].map((p) => ({ midi: p.midi, duration: n.duration })));
      for (let i = track.length - 2; i >= 0; i--) {
        const n = track[i],
          next = track[i + 1];
        if (!n.ties || Math.abs(n.start + n.duration - next.start) > 1e-6) continue;
        n.ties = n.ties.filter((k) => {
          const tone = tones(n)[k];
          const held = tones(next).find((t) => t.midi === tone?.midi);
          if (held && (!next.word || k !== 0)) {
            tone.duration += held.duration;
            held.held = true;
            return true;
          }
          return false;
        });
      }
      return track;
    });
  }

  const vocal = score.parts.filter((p) => p.role === "voice");
  const lineInfo: Line[] = vocal.flatMap((p) =>
    p.voices.map((v, i) => ({ voice: v.id, part: p.id, name: v.name, divisi: i > 0 })),
  );

  const starts = boundaries.map(quarters);
  const tracks = lines(vocal.flatMap((p) => p.voices.map((v) => ({ part: p.id, voice: v.id, notes: v.notes }))));
  const accompaniment = lines(
    score.parts
      .filter((p) => p.role === "accompaniment")
      .flatMap((p) => p.voices.map((v) => ({ part: p.id, voice: v.id, notes: v.notes }))),
  );

  const tempos = playedTempos(score, order, boundaries);
  const meters = order.map(({ m }) => [times[m].beats, times[m].unit] as [number, number]);
  const playedKeys = order.map(({ m }) => keys[m]);
  const keyChanges = playedKeys.flatMap((key, bar) => {
    const prev = playedKeys[bar - 1];
    return prev && (prev.fifths !== key.fifths || prev.mode !== key.mode) ? [{ bar, key }] : [];
  });
  return {
    id: meta.id,
    revision: meta.revision,
    assets: meta.assets ?? [],
    title: score.title,
    composer: score.composer,
    bpm: score.bpm,
    key: playedKeys[0] ?? keys[0],
    meter: meters[0],
    meters,
    groups: order.map(({ m }) => times[m].groups),
    keyChanges,
    tempos,
    boundaries: starts,
    writtenBars: order.map((p) => p.m),
    barLabels: score.measures.map((m) => m.label),
    measureIds: score.measures.map((m) => m.id),
    voices: lineInfo.map((l) => l.name),
    clefs: vocal.flatMap((p) => p.voices.map(() => clefNumber[p.clef])),
    lines: lineInfo,
    verse: meta.verse,
    ...staffNotation(vocal, order, starts),
    tracks,
    accompaniment,
  };
}
