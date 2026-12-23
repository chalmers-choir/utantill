import { tempoClock } from "@utantill/core/tempo";
import type { Report } from "@utantill/core/report";
import { demo, parts } from "@utantill/core/music";
import { cleanSession } from "@utantill/core/pitchFilter";
import { empty, accuracy, passages, tally, type Take, type Tally } from "@utantill/core/take";
type Recording = Pick<Report["recordings"][number], "id" | "played" | "seconds" | "part" | "accuracy"> & {
  take: Take | null;
};
export const ranges = ["all", "7d", "24h"] as const;
export function since(range: (typeof ranges)[number], now = Date.now()) {
  if (range === "all") return;
  return new Date(now - (range === "7d" ? 7 : 1) * 86400000).toISOString();
}
const blank = () => ({ ...empty(), sharp: 0, flat: 0 });
function count(t: ReturnType<typeof blank>, cents: number) {
  tally(t, cents);
  if (cents > 15) t.sharp++;
  else if (cents < -15) t.flat++;
}

// Pauses leave the score timeline intact. Seeks, loops and tempo changes can
// move a voice out of sync, even when the rounded session lengths match.
function mixTiming(take: Take) {
  const first = take.segments[0];
  if (!first) return null;
  const { bpm, beat } = first;
  const clock = tempoClock(take.score?.timing ?? first, bpm);
  let duration = 0;
  for (const segment of take.segments) {
    if (
      segment.bpm !== bpm ||
      Math.abs(segment.at - duration) > 0.001 ||
      Math.abs(clock.time(segment.beat) - clock.time(beat) - duration) > 0.001
    )
      return null;
    duration += segment.duration;
  }
  return {
    ...(take.score?.voices && { voices: take.score.voices }),
    revision: take.score?.revision ?? demo.revision,
    bpm,
    beat,
    duration,
  };
}

// Rows arrive newest first. Use the most recent spelling for display. Each
// measured error is already relative to the tuning in its own recording.
export function scoringReport() {
  const result: Report = { groups: [], recordings: [] };
  const positions = new Map<string, Map<number, number>>();
  const groups = new Map<string, Report["groups"][number]>();
  function add(row: Recording) {
    if (!row.take?.recorded) return;
    const { take } = cleanSession(row);
    if (!take) return;
    const { id, played, seconds, part } = row;
    const song = take.score?.id ?? demo.id;
    const title = take.score?.title ?? demo.title;
    const track = take.score?.track ?? demo.tracks[parts.findIndex((p) => p === part)];
    if (!track) return;
    const key = JSON.stringify([song, part]);
    let group = groups.get(key);
    if (!group) {
      group = {
        song,
        title,
        part,
        boundaries: take.score?.boundaries ?? demo.boundaries,
        total: blank(),
        notes: track.map((note) => ({ note, score: blank(), attempts: 0, misses: 0 })),
      };
      groups.set(key, group);
      positions.set(key, new Map(track.map((n, i) => [n.start, i])));
      result.groups.push(group);
    }
    const total = empty();
    for (const [, c] of take.frames) {
      count(group.total, c);
      tally(total, c);
    }
    result.recordings.push({ id, played, seconds, part, title, song, mix: mixTiming(take), accuracy: accuracy(total) });
    // Match through the transport segments, even for a seek, tempo change
    // or repeated bar. Repeating a note within one take is still one attempt.
    const heard = new Map<number, Tally>();
    let cursor = 0;
    for (const p of passages(take)) {
      // Editing an earlier rest can shift every subsequent array index.
      const target = track[p.index];
      const index = positions.get(key)!.get(target.start);
      if (index === undefined) continue;
      const n = group.notes[index];
      if (n.note.midi !== target.midi || n.note.duration !== target.duration) continue;
      while (cursor < take.frames.length && take.frames[cursor][0] < p.end) {
        const [time, cents] = take.frames[cursor++];
        if (time < p.at) continue;
        count(n.score, cents);
        let sample = heard.get(index);
        if (!sample) heard.set(index, (sample = empty()));
        tally(sample, cents);
      }
    }
    for (const [i, t] of heard) {
      if (t.heard < 3) continue;
      const n = group.notes[i];
      n.attempts++;
      if (t.points / t.heard < 85) n.misses++;
    }
  }
  return { add, result };
}
