import {cMajor,type KeySignature} from "./keySignature";
export const parts = ["Soprano", "Alto", "Tenor", "Bass"] as const;
export const men = ["Tenor 1", "Tenor 2", "Bass 1", "Bass 2"] as const;
export const voiceNames = (song: { voicing?: string; voices?: string[] }) =>
  song.voices ?? (song.voicing === "TTBB" ? men : parts);
export const bars = 16;
export const beats = bars * 4;
// Each column is one SATB chord. Letter case and octave numbers are explicit
// so engraving and playback share exactly the same diatonic spelling.
const opening = [
  ["E4 E4 F4 G4", "C4 C4 C4 E4", "G3 G3 A3 C4", "C3 C3 F3 E3"],
  ["G4 F4 E4 D4", "E4 D4 C4 B3", "C4 A3 G3 G3", "C3 D3 E3 G3"],
  ["C4 C4 D4 E4", "G3 A3 B3 C4", "E3 F3 G3 G3", "C3 F2 G2 C3"],
];
const cadence = ["D4 C4 C4", "B3 C4 G3", "G3 E3 E3", "G2 A2 C3"];
const music = [
  ...opening,
  ["E4 D4 D4", "C4 B3 B3", "G3 G3 G3", "C3 G2 G2"],
  ...opening,
  cadence,
  ["D4 D4 E4 C4", "B3 B3 C4 G3", "G3 G3 G3 E3", "G2 G2 C3 C3"],
  ["D4 E4 F4 E4 C4", "B3 C4 D4 C4 A3", "G3 G3 A3 G3 F3", "G2 C3 D3 E3 F3"],
  ["D4 E4 F4 E4 D4", "B3 C4 D4 C4 B3", "G3 G3 A3 G3 G3", "G2 C3 D3 E3 G3"],
  ["C4 D4 G3", "A3 B3 G3", "F3 G3 D3", "F2 G2 G2"],
  ...opening,
  cadence,
];
const lyrics = [
  "Joy- ful, joy- ful,",
  "we a- dore Thee,",
  "God of glo- ry,",
  "Lord of love!",
  "Hearts un- fold like",
  "flow’rs be- fore Thee,",
  "op’- ning to the",
  "sun a- bove.",
  "Melt the clouds of",
  "sin and _ sad- ness,",
  "drive the _ dark of",
  "doubt a- way.",
  "Giv- er of im-",
  "mor- tal glad- ness,",
  "fill us with the",
  "light of day!",
];
const scale = [0, 2, 4, 5, 7, 9, 11];
export function pitch(name: string) {
  const step = "CDEFGAB".indexOf(name[0]),
    oct = +name[1];
  return { midi: (oct + 1) * 12 + scale[step], line: oct * 7 + step, name };
}
export const notes = music.flatMap((chord, bar) => {
  const voices = chord.map((v) => v.split(" ").map(pitch));
  const words = lyrics[bar].split(" ");
  const lengths =
    words.length === 5
      ? [1, 0.5, 0.5, 1, 1]
      : words.length === 4
        ? [1, 1, 1, 1]
        : bar === 11
          ? [1, 1, 2]
          : [1.5, 0.5, 2];
  let beat = bar * 4;
  return lengths.map((duration, i) => {
    const start = beat;
    beat += duration;
    return { start, duration, word: words[i], voices: voices.map((v) => v[i]) };
  });
});
export const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const midiFor = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export function noteName(midi: number) {
  const n = Math.round(midi);
  return (
    "C C♯ D E♭ E F F♯ G A♭ A B♭ B".split(" ")[n % 12] + (Math.floor(n / 12) - 1)
  );
}
export function currentNote(beat: number) {
  return notes.findIndex((n) => beat >= n.start && beat < n.start + n.duration);
}

export type VoiceNote = ReturnType<typeof pitch> & {
  start: number;
  duration: number;
  bar: number;
  word: string;
  cents: number;
  explicit?: boolean;
  extra?: ReturnType<typeof pitch>[];
};
export type AssetCheck = {
  file: string;
  status: "score" | "matched" | "partial" | "unchecked" | "mismatch";
  detail: string;
};
export type Song = {
  voices?: string[];
  clefs?: number[];
  tempos?: import("./tempo").TempoChange[];
  key:KeySignature;
  keyChanges?: { bar: number; key: KeySignature }[];
  id: string;
  revision: number;
  title: string;
  composer: string;
  bpm: number;
  meter: [number, number];
  meters?: [number, number][];
  boundaries: number[];
  // Imports only. The written measure behind each played bar after repeats
  // and verses are expanded, and the printed number of each written measure.
  writtenBars?: number[];
  barLabels?: string[];
  tracks: VoiceNote[][];
  assets: AssetCheck[];
};
// The old stored shape, read only by `fromLegacy`. Independent divisi lived in
// `backing`, attached to the line at `channel`.
export type LegacySong = Song & {
  voicing?: "SATB" | "TTBB";
  backing?: { channel: number; notes: VoiceNote[] }[];
};
export const demo: Song = {
  key:cMajor,
  id: "ode-to-joy",
  revision: 1,
  title: "Ode to Joy",
  composer: "Ludwig van Beethoven",
  bpm: 88,
  meter: [4, 4],
  boundaries: Array.from({ length: bars + 1 }, (_, i) => i * 4),
  assets: [],
  tracks: parts.map((_, i) =>
    notes.map((n) => ({
      ...n.voices[i],
      start: n.start,
      duration: n.duration,
      word: n.word,
      bar: Math.floor(n.start / 4),
      cents: 0,
    })),
  ),
};
export const tuned = (n: VoiceNote) => n.midi + n.cents / 100;
export function noteIndex(track: VoiceNote[], beat: number) {
  let lo = 0,
    hi = track.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (track[mid].start + track[mid].duration <= beat + 1e-7) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
export function barAt(song: Pick<Song, "boundaries">, beat: number) {
  let lo = 0;
  let hi = song.boundaries.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (song.boundaries[mid] <= beat + 1e-7) lo = mid;
    else hi = mid;
  }
  return lo;
}
