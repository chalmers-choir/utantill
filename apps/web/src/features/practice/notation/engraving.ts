import { type Song, type VoiceNote } from "@utantill/core/music";

// A written note may be tied into the next one (the editor's written view).
export type LayoutNote = VoiceNote & { tie?: boolean };
type Layout = Pick<Song, "boundaries" | "key" | "keyChanges" | "meters" | "tempos"> & { tracks: LayoutNote[][] };

// Build a shared horizontal scale for all staves. Give short syllables room
// without stretching an entire score to the width of its shortest note.
export function layoutScore(song: Layout, spacing: number) {
  const inset = new Map<number, number>();
  const grid = new Map<number, number>(song.boundaries.map((t) => [t, 0]));
  const notes = song.tracks.map((track) => fragments(track, song.boundaries));
  const rests = notes.map((track) => {
    const gaps: { start: number; duration: number; whole: boolean }[] = [];
    let cursor = 0;
    for (let i = 0; i < song.boundaries.length - 1; i++) {
      const start = song.boundaries[i],
        end = song.boundaries[i + 1];
      let t = start;
      while (track[cursor] && track[cursor].start + track[cursor].duration <= start + 1e-6) cursor++;
      for (let j = cursor; track[j]?.start < end; j++) {
        const n = track[j];
        if (n.start > t + 0.00001) gaps.push({ start: t, duration: n.start - t, whole: false });
        t = n.start + n.duration;
        if (n.start === start && n.extra?.length)
          inset.set(start, Math.max(inset.get(start) ?? 0, 14 * n.extra.length + 10));
        grid.set(
          n.start,
          Math.max(
            grid.get(n.start) ?? 0,
            Math.max(46 + (n.extra?.length ?? 0) * 28, 18 + n.word.length * 9),
          ),
        );
      }
      if (end > t + 0.00001) gaps.push({ start: t, duration: end - t, whole: t === start });
    }
    return gaps.flatMap((gap) => {
      if (gap.whole) return [gap];
      const pieces = rhythm(gap.start, gap.duration);
      for (const r of pieces) grid.set(r.start, Math.max(grid.get(r.start) ?? 0, 40));
      return pieces.map((r) => ({ ...r, whole: false }));
    });
  });
  const signatures = new Map<number, { fifths: number; cancel: number; width: number }>();
  let previous = song.key?.fifths ?? 0;
  for (const {bar, key: {fifths}} of song.keyChanges ?? []) {
    const cancel = fifths === 0 ? previous : 0;
    signatures.set(song.boundaries[bar], { fifths, cancel, width: 14 + 11 * Math.abs(fifths || cancel) });
    previous = fifths;
  }
  const meterChanges = new Set<number>();
  song.meters?.forEach(([beats, unit], bar, meters) => {
    if (bar && (beats !== meters[bar - 1][0] || unit !== meters[bar - 1][1]))
      meterChanges.add(song.boundaries[bar]);
  });
  for (const change of song.tempos ?? []) grid.set(change.start, Math.max(100, grid.get(change.start) ?? 0));
  const times = [...grid.keys()].sort((a, b) => a - b);
  const offsets = [0];
  for (let i = 1; i < times.length; i++) {
    const prev = times[i - 1],
      t = times[i];
    const room = Math.max(34, ((grid.get(prev) ?? 0) + (grid.get(t) ?? 0)) / 2);
    offsets.push(
      offsets[i - 1] +
        Math.max(room, (t - prev) * spacing) +
        (signatures.get(t)?.width ?? 0) +
        (meterChanges.has(t) ? 34 : 0) +
        (inset.get(t) ?? 0),
    );
  }
  function at(t: number) {
    let lo = 0,
      hi = times.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    return offsets[lo] + ((offsets[hi] - offsets[lo]) * (t - times[lo])) / (times[hi] - times[lo]);
  }
  return { at, rests, signatures, meterChanges, notes, inset };
}

// The performance model stores a tie as one attack. Break the display into
// written values without introducing new attacks, syllables or scoring targets.
const values = [6, 4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 0.25, 0.1875, 0.125];
function rhythm(start: number, duration: number) {
  const pieces: { start: number; duration: number }[] = [];
  let left = duration;
  while (left > 1e-5) {
    const value = values.find((d) => d <= left + 1e-5);
    if (!value || Math.abs(left * 16 - Math.round(left * 16)) > 1e-4) {
      pieces.push({ start, duration: left });
      break;
    }
    pieces.push({ start, duration: value });
    left -= value;
    start += value;
  }
  return pieces;
}
function fragments(track: LayoutNote[], boundaries: number[]) {
  return track.flatMap((n, index) => {
    const end = n.start + n.duration;
    const pieces = [];
    let start = n.start;
    for (let bar = n.bar; start < end - 1e-5 && bar < boundaries.length - 1; bar++) {
      const stop = Math.min(end, boundaries[bar + 1]);
      for (const r of rhythm(start, stop - start)) {
        const continuation = r.start !== n.start;
        pieces.push({
          ...r,
          index,
          continuation,
          bar,
          word: continuation ? "" : n.word,
          extra: n.extra,
          tie: r.start + r.duration < end - 1e-5 || !!n.tie,
        });
      }
      start = stop;
    }
    return pieces;
  });
}

export function visible<T extends { start: number; duration: number }>(
  items: T[],
  x: (t: number) => number,
  left: number,
  right: number,
) {
  let lo = 0,
    hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const n = items[mid];
    if (x(n.start + n.duration) < left - 50) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < items.length && x(items[end].start) < right + 50) end++;
  return items.slice(lo, end);
}
