import type { KeySignature } from "../keySignature";
import type { AssetCheck, Song, VoiceNote } from "../music";
import type { TempoChange } from "../tempo";
import { legacyPitch, midiOf } from "./pitch";
import { quarters } from "./ticks";
import type { Clef, Measure, Note, Score, Syllable, TimeSignature } from "./types";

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

const clefNumber: Record<Clef, number> = { treble: 0, treble8: 2, bass: 3 };

export type NoteRef = { part: string; voice: string; note: string; m: number; verse: number };
export type PlayedNote = VoiceNote & { ref: NoteRef };
export type Line = { voice: string; part: string; name: string; divisi: boolean };
// The played timeline in the shape practice, playback and scoring read.
export type Performance = Song & {
  tracks: PlayedNote[][];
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

export function unroll(score: Score, meta: { id: string; revision: number; assets?: AssetCheck[] }): Performance {
  const order = playOrder(score);
  const times = activeTimes(score);
  const keys = activeKeys(score);
  const boundaries = [0];
  for (const { m } of order) boundaries.push(boundaries.at(-1)! + score.measures[m].length);
  const verses = order.map((p) => verseFor(score, p));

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
        if (own[verse]) return syllableWord(own[verse]);
        // Another note of this voice carries the verse here: this one is held.
        if (sungIn[n.m].has(verse)) return "";
        const lowest = Object.keys(own)
          .map(Number)
          .sort((a, b) => a - b)[0];
        return lowest ? syllableWord(own[lowest]) : "";
      };
      const track: PlayedNote[] = [];
      let previous: { index: number; played: PlayedNote } | undefined;
      order.forEach((played, bar) => {
        const origin = boundaries[bar];
        for (const i of byMeasure[played.m]) {
          const n = notes[i];
          const start = origin + n.offset;
          const word = lyric(n, verses[bar]);
          const prior = previous && notes[previous.index];
          // A tie joins the next written note unless this verse sings a syllable on it.
          if (
            prior?.tie &&
            previous!.index === i - 1 &&
            !word &&
            midiOf(prior.pitches[0]) === midiOf(n.pitches[0]) &&
            previous!.played.start + previous!.played.duration === start
          ) {
            previous!.played.duration += n.duration;
            previous = { index: i, played: previous!.played };
            continue;
          }
          const [main, ...extra] = n.pitches;
          const note: PlayedNote = {
            ...legacyPitch(main),
            start,
            duration: n.duration,
            bar,
            word,
            cents: n.cents ?? 0,
            ...(n.explicit ? { explicit: true } : {}),
            ...(extra.length ? { extra: extra.map(legacyPitch) } : {}),
            ref: { part, voice, note: n.id, m: played.m, verse: verses[bar] },
          };
          track.push(note);
          previous = { index: i, played: note };
        }
      });
      // Convert ticks to quarter notes once the timeline is complete.
      for (const n of track) {
        n.start = quarters(n.start);
        n.duration = quarters(n.duration);
      }
      return track;
    });
  }

  const vocal = score.parts.filter((p) => p.role === "voice");
  const lineInfo: Line[] = vocal.flatMap((p) =>
    p.voices.map((v, i) => ({ voice: v.id, part: p.id, name: v.name, divisi: i > 0 })),
  );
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
    keyChanges,
    tempos,
    boundaries: boundaries.map(quarters),
    writtenBars: order.map((p) => p.m),
    barLabels: score.measures.map((m) => m.label),
    measureIds: score.measures.map((m) => m.id),
    voices: lineInfo.map((l) => l.name),
    clefs: vocal.flatMap((p) => p.voices.map(() => clefNumber[p.clef])),
    lines: lineInfo,
    tracks,
    accompaniment,
  };
}
