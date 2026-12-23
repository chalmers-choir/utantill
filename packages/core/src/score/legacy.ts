import { barAt, voiceNames, type LegacySong as Song, type VoiceNote } from "../music";
import { parsePitch, type Pitch } from "./pitch";
import { ticks } from "./ticks";
import { SCHEMA_VERSION, type Clef, type Measure, type Note, type Part, type Score, type Syllable } from "./types";

// Converts a score stored in the old expanded format. Every played bar
// becomes a written measure, so repeats are written out; lyrics become verse 1.
// Used for the demo and for songs whose sources can no longer be imported.
export function fromLegacy(song: Song): Score {
  const bars = song.boundaries.length - 1;
  const starts = song.boundaries.map(ticks);
  let lastTime = "",
    lastKey = "";
  const measures: Measure[] = Array.from({ length: bars }, (_, b) => {
    const [beats, unit] = song.meters?.[b] ?? song.meter;
    let key = song.key;
    for (const change of song.keyChanges ?? []) if (change.bar <= b) key = change.key;
    const time = { beats, unit: unit as 1 | 2 | 4 | 8 | 16 };
    const m: Measure = {
      id: "m" + (b + 1),
      label:
        song.barLabels && song.writtenBars ? (song.barLabels[song.writtenBars[b]] ?? String(b + 1)) : String(b + 1),
      length: starts[b + 1] - starts[b],
    };
    if (JSON.stringify(time) !== lastTime) m.time = time;
    if (JSON.stringify(key) !== lastKey) m.key = { ...key };
    lastTime = JSON.stringify(time);
    lastKey = JSON.stringify(key);
    return m;
  });
  let noteId = 0;
  const pitchOf = (p: { name: string }): Pitch => parsePitch(p.name) ?? { step: "C", alter: 0, octave: 4 };
  const syllable = (word: string): Syllable | undefined => {
    const text = word.trim();
    if (!text || text === "_") return undefined;
    return text.endsWith("-") ? { text: text.slice(0, -1), syllabic: "begin" } : { text, syllabic: "single" };
  };
  function convert(track: VoiceNote[]): Note[] {
    const out: Note[] = [];
    for (const n of track) {
      let start = ticks(n.start);
      const end = start + ticks(n.duration);
      let first = true;
      while (start < end) {
        const bar = barAt(song, start / ticks(1));
        const stop = Math.min(end, starts[bar + 1]);
        const lyric = first ? syllable(n.word) : undefined;
        out.push({
          id: "n" + ++noteId,
          m: bar,
          offset: start - starts[bar],
          duration: stop - start,
          pitches: [pitchOf(n), ...(n.extra ?? []).map(pitchOf)],
          ...(stop < end ? { tie: true } : {}),
          ...(lyric ? { lyrics: { "1": lyric } } : {}),
          ...(n.cents ? { cents: n.cents } : {}),
          ...(n.explicit ? { explicit: true } : {}),
        });
        first = false;
        start = stop;
      }
    }
    return out;
  }
  const names = voiceNames(song);
  const clefOf = (i: number): Clef => {
    const c = song.clefs?.[i] ?? (song.voicing === "TTBB" ? (i < 2 ? 2 : 3) : Math.min(i, 3));
    return c === 3 ? "bass" : c === 2 ? "treble8" : "treble";
  };
  const parts: Part[] = song.tracks.map((track, i) => ({
    id: "P" + (i + 1),
    name: names[i],
    role: "voice",
    clef: clefOf(i),
    voices: [
      { id: `P${i + 1}V1`, name: names[i], notes: convert(track) },
      ...(song.backing ?? [])
        .filter((b) => b.channel === i)
        .map((b, k) => ({ id: `P${i + 1}V${k + 2}`, name: `${names[i]} div. ${k + 2}`, notes: convert(b.notes) })),
    ],
  }));
  const tempos = (song.tempos ?? []).map((t) => {
    const at = ticks(t.start);
    const bar = barAt(song, t.start);
    const ramp = ticks(t.end) - at;
    return { m: bar, offset: at - starts[bar], bpm: t.bpm, ...(ramp > 0 ? { ramp } : {}) };
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    title: song.title,
    composer: song.composer,
    bpm: song.bpm,
    measures,
    parts,
    tempos,
    throughs: 1,
  };
}
