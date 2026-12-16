import { noteIndex } from "@utantill/core/music";
import { tempoClock } from "@utantill/core/tempo";
import type { Take } from "@utantill/core/take";

// Review and scoring walk both timelines in increasing order. Seeks change
// the beat, while the elapsed recording time stays continuous.
export function recordingProblem(take: Take) {
  let duration = 0;
  for (const segment of take.segments) {
    if (Math.abs(segment.at - duration) > 0.001) return "Recording segments must be continuous.";
    duration += segment.duration;
  }
  if (duration > 86400) return "Recording exceeds 24 hours.";
  if (take.frames.some(([time], i) => time > duration + 0.001 || (i && time <= take.frames[i - 1][0])))
    return "Pitch samples must be in order and within the recording.";

  if (!take.score) return;
  const { boundaries, track, timing } = take.score;
  const end = boundaries.at(-1)!;
  if (boundaries[0] !== 0 || boundaries.some((beat, i) => i && beat <= boundaries[i - 1]))
    return "Invalid measure boundaries.";
  if (take.segments.some((s) => s.beat >= end) || timing?.tempos?.some((m) => m.start >= end || m.end > end))
    return "Recording position outside the score.";

  let previous = 0;
  for (const note of track) {
    if (
      note.bar >= boundaries.length - 1 ||
      note.start < previous - 0.00001 ||
      note.duration < 0.00001 ||
      note.start + note.duration > end + 0.00001
    )
      return "Invalid recording note timing.";
    if (
      note.midi < 0 ||
      note.midi > 127 ||
      note.extra?.some((p) => !Number.isInteger(p.midi) || p.midi < 0 || p.midi > 127)
    )
      return "Invalid recording pitch.";
    previous = note.start + note.duration;
  }

  // A series of seeks can revisit the same section many times. Bound the
  // expanded review independently of the size of the submitted score.
  const clock = tempoClock(timing ?? { bpm: 60 });
  let passages = 0;
  for (const segment of take.segments) {
    const elapsed = (segment.duration * segment.bpm) / (timing?.bpm ?? 60);
    const stop = clock.beat(clock.time(segment.beat) + elapsed);
    for (let i = noteIndex(track, segment.beat); i < track.length && track[i].start < stop; i++) {
      if (++passages > 150000) return "Too many note passages in one recording.";
    }
  }
}
