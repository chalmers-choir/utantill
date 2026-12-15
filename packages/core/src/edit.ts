import { writtenPitch, signs } from "./keySignature";
import { type Song, type VoiceNote, voiceNames } from "./music";

export function clefFor(song: Song, part: number) {
  return song.clefs?.[part] ?? (song.voicing === "TTBB" ? (part < 2 ? 2 : 3) : Math.min(part, 3));
}

function validPitch(p: Pick<VoiceNote, "line" | "name" | "midi">) {
  const alter = signs.indexOf(p.name.slice(1, -1)) - 2;
  if (alter < -2 || !Number.isInteger(p.line) || p.line < 0 || p.line > 62) return false;
  const expected = writtenPitch(p.line, alter);
  return expected.name === p.name && expected.midi === p.midi;
}

// The timeline belongs to the stored score. Imported ties may cross barlines.
export function scoreProblem(song: Song) {
  const { tracks, boundaries, backing = [], tempos = [] } = song;
  const end = boundaries.at(-1)!;
  const names = voiceNames(song);
  if (
    names.length !== tracks.length ||
    (song.clefs && song.clefs.length !== tracks.length) ||
    backing.some((b) => b.channel >= tracks.length)
  )
    return "Each voice needs a name and a valid staff.";
  if (tempos.some((t) => t.start >= end || t.end > end)) return "Tempo changes must fit within the score.";
  if (song.keyChanges?.some(({ bar }, i, changes) =>
    !Number.isInteger(bar) || bar <= (changes[i - 1]?.bar ?? 0) || bar >= boundaries.length - 1
  )) return "Key changes must be in order, once per bar after the opening bar.";
  let count = 0;
  for (const track of [...tracks, ...backing.map((b) => b.notes)]) {
    let previous = 0;
    for (const n of track) {
      const bar = n.bar;
      if (
        bar >= boundaries.length - 1 ||
        n.start < boundaries[bar] ||
        n.start >= boundaries[bar + 1] ||
        n.start < previous - 0.00001 ||
        n.duration < 0.00001 ||
        n.start + n.duration > end + 0.00001
      )
        return "Check the note timing in bar " + (bar + 1) + ". Notes in one line cannot overlap.";
      if (!validPitch(n) || n.extra?.some((p) => !validPitch(p))) return "Invalid pitch in bar " + (bar + 1);
      previous = n.start + n.duration;
      count++;
    }
  }
  if (count > 30000) return "Score exceeds 30,000 notes.";
  return "";
}

export function alignLyrics(track: VoiceNote[], source: VoiceNote[]) {
  const words = new Map(source.filter((n) => n.word).map((n) => [n.start, n.word]));
  return track.map((n) => (n.word || !words.has(n.start) ? n : { ...n, word: words.get(n.start)! }));
}

// Paste one syllable per attack. Hyphens stay with the preceding syllable.
export function underlay(text: string) {
  return text
    .trim()
    .replace(/-(?=\S)/gu, "- ")
    .split(/\s+/u)
    .filter(Boolean);
}

export function blankScore(bars: number, meter: Song["meter"], voicing: "SATB" | "TTBB"): Song {
  const length = (meter[0] * 4) / meter[1];
  return {
    title: "Untitled",
    composer: "",
    id: "",
    revision: 1,
    assets: [],
    bpm: 88,
    key: { fifths: 0, mode: "major" },
    voicing,
    meter,
    boundaries: Array.from({ length: bars + 1 }, (_, i) => i * length),
    tracks: [[], [], [], []],
  };
}
