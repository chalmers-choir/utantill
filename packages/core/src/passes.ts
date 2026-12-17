import type { Song, VoiceNote } from "./music";

// Imported scores play repeats and verses out in full. `writtenBars` maps each
// played bar back to the measure printed in the source, so a pass through a
// written measure doubles as its verse number.
export const writtenBar = (song: Song, bar: number) => song.writtenBars?.[bar] ?? bar;

export function writtenCount(song: Song) {
  return song.barLabels?.length ?? (song.writtenBars ? Math.max(-1, ...song.writtenBars) + 1 : song.boundaries.length - 1);
}

export const printedLabel = (song: Song, written: number) => song.barLabels?.[written] ?? String(written + 1);

export const printedBar = (song: Song, bar: number) => printedLabel(song, writtenBar(song, bar));

// The pass through its written measure for every played bar, starting at 1.
export function passes(song: Song) {
  const seen = new Map<number, number>();
  return song.boundaries.slice(0, -1).map((_, bar) => {
    const written = writtenBar(song, bar);
    const pass = (seen.get(written) ?? 0) + 1;
    seen.set(written, pass);
    return pass;
  });
}

// Played bars for each written measure, in playing order.
export function playedBars(song: Song) {
  const map = new Map<number, number[]>();
  song.boundaries.slice(0, -1).forEach((_, bar) => {
    const written = writtenBar(song, bar);
    map.set(written, [...(map.get(written) ?? []), bar]);
  });
  return map;
}

export const hasRepeats = (song: Song) =>
  !!song.writtenBars && new Set(song.writtenBars).size < song.writtenBars.length;

export function linkedBars(song: Song, bar: number) {
  return playedBars(song).get(writtenBar(song, bar)) ?? [bar];
}

// "printed 3 · verse 2" for an imported repeat, or nothing when the played
// and printed numbers agree and the bar is heard once.
export function barContext(song: Song, bar: number) {
  const printed = printedBar(song, bar);
  const times = linkedBars(song, bar).length;
  const parts = [];
  if (printed !== String(bar + 1)) parts.push("printed " + printed);
  if (times > 1) parts.push("verse " + passes(song)[bar] + " of " + times);
  return parts.join(" · ");
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const music = (n: VoiceNote, offset: number) =>
  JSON.stringify([
    Math.round((n.start - offset) * 1e6),
    Math.round(n.duration * 1e6),
    n.name,
    n.midi,
    n.line,
    n.cents,
    !!n.explicit,
    (n.extra ?? []).map((p) => p.name),
  ]);

// Copy note edits to every other pass through the same written measure.
// Each pass keeps its own syllables, matched by position in the bar.
export function linkRepeats(song: Song, before: VoiceNote[], after: VoiceNote[]) {
  if (!hasRepeats(song)) return after;
  const { boundaries } = song;
  const group = (track: VoiceNote[]) => {
    const bars = new Map<number, VoiceNote[]>();
    for (const n of track) bars.set(n.bar, [...(bars.get(n.bar) ?? []), n]);
    return (bar: number) => bars.get(bar) ?? [];
  };
  const old = group(before);
  const inAfter = group(after);
  const signature = (notes: VoiceNote[], bar: number) => notes.map((n) => music(n, boundaries[bar])).join("|");
  const changed = [...new Set([...before, ...after].map((n) => n.bar))]
    .filter((bar) => signature(old(bar), bar) !== signature(inAfter(bar), bar))
    .sort((a, b) => a - b);
  const edited = new Set(changed);
  const replaced = new Map<number, VoiceNote[]>();
  for (const bar of changed) {
    const length = boundaries[bar + 1] - boundaries[bar];
    for (const other of linkedBars(song, bar)) {
      if (edited.has(other) || replaced.has(other)) continue;
      if (!near(boundaries[other + 1] - boundaries[other], length)) continue;
      const shift = boundaries[other] - boundaries[bar];
      const words = new Map(inAfter(other).map((n) => [Math.round((n.start - boundaries[other]) * 1e6), n.word]));
      replaced.set(
        other,
        inAfter(bar).map((n) => ({
          ...n,
          start: Math.round((n.start + shift) * 1e6) / 1e6,
          bar: other,
          word: words.get(Math.round((n.start - boundaries[bar]) * 1e6)) ?? "",
        })),
      );
    }
  }
  if (!replaced.size) return after;
  return [...after.filter((n) => !replaced.has(n.bar)), ...[...replaced.values()].flat()].sort((a, b) => a.start - b.start);
}

// Played bars in one verse of a song that repeats from its first bar, such
// as a strophic import. Equal to the whole length otherwise.
export function versePeriod(song: Song) {
  const order = song.writtenBars;
  const length = song.boundaries.length - 1;
  if (!order || order.length !== length) return length;
  for (let p = 1; p <= length / 2; p++)
    if (length % p === 0 && order.every((w, i) => w === order[i % p])) return p;
  return length;
}
