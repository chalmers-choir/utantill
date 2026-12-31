import { type Song, type VoiceNote } from "@utantill/core/music";

import { ticks, type Performance, type Written } from "@utantill/core/score";
// A written note may be tied into the next one (the editor's written view).
export type LayoutNote = VoiceNote & {
  extend?: boolean;
  ties?: number[];
  fragments?: { duration: number; written?: Written }[];
  tie?: boolean;
  written?: Written;
};
type Layout = Pick<Song, "boundaries" | "key" | "keyChanges" | "meters" | "tempos"> & {
  tracks: LayoutNote[][];
  marks?: Performance["marks"];
  groups?: Performance["groups"];
  staffRests?: Performance["staffRests"];
};

// Build a shared horizontal scale for all staves. Give short syllables room
// without stretching an entire score to the width of its shortest note.
export function layoutScore(song: Layout, spacing: number) {
  const inset = new Map<number, number>();
  const grid = new Map<number, number>(song.boundaries.map((t) => [t, 0]));
  const notes = song.tracks.map((track) => fragments(track, song));
  const rests = notes.map((track, row) => {
    const explicit = new Map(song.staffRests?.[row]?.map((r) => [ticks(r.start), r]));
    const gaps: { bar: number; start: number; duration: number; whole: boolean }[] = [];
    let cursor = 0;
    for (let i = 0; i < song.boundaries.length - 1; i++) {
      const start = song.boundaries[i],
        end = song.boundaries[i + 1];
      let t = start;
      while (track[cursor] && track[cursor].start + track[cursor].duration <= start + 1e-6) cursor++;
      for (let j = cursor; track[j]?.start < end; j++) {
        const n = track[j];
        if (n.start > t + 0.00001) gaps.push({ bar: i, start: t, duration: n.start - t, whole: false });
        t = n.start + n.duration;
        if (n.start === start && n.extra?.length)
          inset.set(start, Math.max(inset.get(start) ?? 0, 14 * n.extra.length + 10));
        grid.set(
          n.start,
          Math.max(grid.get(n.start) ?? 0, Math.max(46 + (n.extra?.length ?? 0) * 28, 18 + n.word.length * 9)),
        );
      }
      if (end > t + 0.00001) gaps.push({ bar: i, start: t, duration: end - t, whole: t === start });
    }
    return gaps.flatMap((gap) => {
      const pieces: { start: number; duration: number; written?: Written }[] = [];
      const end = gap.start + gap.duration;
      for (let t = gap.start; t < end - 1e-5;) {
        const rest = explicit.get(ticks(t));
        if (!rest || rest.start + rest.duration > end + 1e-5) {
          if (gap.whole && !pieces.length) return [{ ...gap, written: undefined }];
          pieces.push(...grouped(song, gap.bar, t, end - t, true));
          break;
        }
        pieces.push(rest);
        t += rest.duration;
      }
      for (const r of pieces) grid.set(r.start, Math.max(grid.get(r.start) ?? 0, 40));
      return pieces.map((r) => ({ ...r, whole: false }));
    });
  });
  for (const row of song.marks ?? []) {
    const room = new Map<number, number>();
    for (const m of row) {
      const pad = m.kind === "grace" ? 24 : m.kind === "clef" ? 38 : m.kind === "words" ? m.value.length * 14 : 0;
      if (!pad) continue;
      const width = (room.get(m.start) ?? 0) + pad;
      room.set(m.start, width);
      if (m.kind !== "words") inset.set(m.start, Math.max(width, inset.get(m.start) ?? 0));
      grid.set(m.start, Math.max(grid.get(m.start) ?? 0, width + 46));
    }
  }
  const signatures = new Map<number, { fifths: number; cancel: number; width: number }>();
  let previous = song.key?.fifths ?? 0;
  for (const {
    bar,
    key: { fifths },
  } of song.keyChanges ?? []) {
    const cancel = fifths === 0 ? previous : 0;
    signatures.set(song.boundaries[bar], { fifths, cancel, width: 14 + 11 * Math.abs(fifths || cancel) });
    previous = fifths;
  }
  const meterChanges = new Set<number>();
  song.meters?.forEach(([beats, unit], bar, meters) => {
    if (
      bar &&
      (beats !== meters[bar - 1][0] ||
        unit !== meters[bar - 1][1] ||
        song.groups?.[bar]?.join() !== song.groups?.[bar - 1]?.join())
    )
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
  const spans = notes.map((track, i) => rhythmSpans([...track, ...rests[i]].sort((a, b) => a.start - b.start)));
  return { spans, at, rests, signatures, meterChanges, notes, inset };
}

type Event = { start: number; duration: number; written?: Written; index?: number; beamed?: boolean };
export type Span = { start: number; duration: number } & (
  | { kind: "beam"; level: number; hook?: 1 | -1 }
  | { kind: "tuplet"; number: number; bracket: boolean }
);
function rhythmSpans(events: Event[]) {
  const spans: Span[] = [];
  const beams = new Map<number, Event[]>();
  let group: Event[] = [];
  function finish() {
    const first = group[0],
      last = group.at(-1);
    if (first && last)
      spans.push({
        kind: "tuplet",
        start: first.start,
        duration: last.start - first.start,
        number: first.written!.actual!,
        bracket: first.written!.bracket ?? !first.beamed,
      });
    group = [];
  }
  for (const event of events) {
    const w = event.written;
    w?.beams?.forEach((mark, level) => {
      if (mark === "forward hook" || mark === "backward hook") {
        spans.push({ kind: "beam", start: event.start, duration: 0, level, hook: mark === "forward hook" ? 1 : -1 });
        return;
      }
      if (mark === "begin") beams.set(level, []);
      const beam = beams.get(level);
      if (!beam) return;
      if (event.index !== undefined) beam.push(event);
      if (mark === "end") {
        if (beam.length > 1) {
          if (!level) for (const n of beam) n.beamed = true;
          spans.push({ kind: "beam", start: beam[0].start, duration: beam.at(-1)!.start - beam[0].start, level });
        }
        beams.delete(level);
      }
    });
    if (!w?.actual || w.tuplet === "start" || w.actual !== group[0]?.written?.actual) finish();
    if (w?.actual) {
      group.push(event);
      if (w.tuplet === "stop" || (group[0].written?.tuplet !== "start" && group.length === w.actual)) finish();
    }
  }
  finish();
  return spans.sort((a, b) => a.start - b.start);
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
function grouped(song: Layout, bar: number, start: number, duration: number, rest = false) {
  const [beats, unit] = song.meters?.[bar] ?? [4, 4];
  const beat = 4 / unit;
  const groups =
    song.groups?.[bar] ??
    (unit >= 8 && beats % 3 === 0 && beats > 3
      ? Array<number>(beats / 3).fill(3)
      : unit === 8 && beats === 5
        ? [3, 2]
        : undefined);
  if (start === song.boundaries[bar] && start + duration === song.boundaries[bar + 1] && values.includes(duration))
    return [{ start, duration }];
  const end = start + duration;
  let boundary = song.boundaries[bar];
  const cuts = [start];
  for (const size of groups ?? Array<number>(beats).fill(1)) {
    boundary += size * beat;
    if (boundary <= start + 1e-5 || boundary >= end - 1e-5) continue;
    const offset = (start - song.boundaries[bar]) / beat;
    if (
      groups ||
      Math.abs(offset - Math.round(offset)) > 1e-5 ||
      (beats === 4 &&
        size === 1 &&
        boundary === song.boundaries[bar] + 2 * beat &&
        (rest || (offset === 1 && duration < 3 * beat)))
    )
      cuts.push(boundary);
  }
  cuts.push(end);
  return cuts.slice(1).flatMap((stop, i) => rhythm(cuts[i], stop - cuts[i]));
}
function fragments(track: LayoutNote[], song: Layout) {
  const { boundaries } = song;
  return track.flatMap((n, index) => {
    const end = n.start + n.duration;
    let offset = n.start;
    const segments = new Map(
      n.fragments?.map((f) => {
        const t = ticks(offset);
        offset += f.duration;
        return [t, f];
      }),
    );
    const pieces = [];
    let start = n.start;
    for (let bar = n.bar; start < end - 1e-5 && bar < boundaries.length - 1; bar++) {
      const segment = segments.get(ticks(start));
      const stop = Math.min(end, boundaries[bar + 1], segment ? start + segment.duration : Infinity);
      const source = segment ? segment.written : n.written;
      const fullBar = start === boundaries[bar] && stop === boundaries[bar + 1];
      const written =
        source?.actual || source?.beams || fullBar || (source?.dots && source.dots > 1) ? source : undefined;
      for (const r of written ? [{ start, duration: stop - start }] : grouped(song, bar, start, stop - start)) {
        const continuation = r.start !== n.start;
        pieces.push({
          ...r,
          beamed: false,
          written: Math.abs(r.duration - (segment?.duration ?? n.duration)) < 1e-6 ? source : written,
          ties: r.start + r.duration < end - 1e-5 || n.tie ? undefined : n.ties,
          index,
          continuation,
          bar,
          extend: n.extend,
          word: continuation ? "" : n.word,
          extra: n.extra,
          tie: r.start + r.duration < end - 1e-5 || !!n.tie,
        });
      }
      if (stop < boundaries[bar + 1] - 1e-5) bar--;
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
