import { type Song } from "@utantill/core/music";

// Build a shared horizontal scale for all staves. Give short syllables room
// without stretching an entire score to the width of its shortest note.
export function layoutScore(song: Song, spacing: number) {
  const grid = new Map<number, number>(song.boundaries.map((t) => [t, 0]));
  const rests = song.tracks.map((track) => {
    const gaps: { start: number; duration: number; whole: boolean }[] = [];
    let cursor = 0;
    for (let i = 0; i < song.boundaries.length - 1; i++) {
      const start = song.boundaries[i],
        end = song.boundaries[i + 1];
      let t = start;
      while (
        track[cursor] &&
        track[cursor].start + track[cursor].duration <= start + 1e-6
      )
        cursor++;
      for (let j = cursor; track[j]?.start < end; j++) {
        const n = track[j];
        if (n.start > t + 0.00001)
          gaps.push({ start: t, duration: n.start - t, whole: false });
        t = n.start + n.duration;
        grid.set(
          n.start,
          Math.max(
            grid.get(n.start) ?? 0,
            Math.min(82, 16 + n.word.length * 8),
          ),
        );
      }
      if (end > t + 0.00001)
        gaps.push({ start: t, duration: end - t, whole: t === start });
    }
    return gaps;
  });
  const meterChanges = new Set<number>();
  song.meters?.forEach(([beats, unit], bar, meters) => {
    if (bar && (beats !== meters[bar - 1][0] || unit !== meters[bar - 1][1]))
      meterChanges.add(song.boundaries[bar]);
  });
  const times = [...grid.keys()].sort((a, b) => a - b);
  const offsets = [0];
  for (let i = 1; i < times.length; i++) {
    const prev = times[i - 1],
      t = times[i];
    const room = Math.max(34, ((grid.get(prev) ?? 0) + (grid.get(t) ?? 0)) / 2);
    offsets.push(offsets[i - 1] + Math.max(room, (t - prev) * spacing) + (meterChanges.has(t) ? 34 : 0));
  }
  function at(t: number) {
    let lo = 0,
      hi = times.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    return (
      offsets[lo] +
      ((offsets[hi] - offsets[lo]) * (t - times[lo])) / (times[hi] - times[lo])
    );
  }
  return { at, rests, meterChanges };
}
