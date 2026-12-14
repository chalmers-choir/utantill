import { notes, tuned, type VoiceNote } from "./music";
export type Frame = [time: number, cents: number];
export type Segment = {
  at: number;
  beat: number;
  bpm: number;
  duration: number;
};
export type Take = {
  score?: {
    id: string;
    revision: number;
    title: string;
    track: VoiceNote[];
    boundaries: number[];
  };
  segments: Segment[];
  frames: Frame[];
  recorded: boolean;
};
export type Tally = {
  heard: number;
  points: number;
  signed: number;
  absolute: number;
};
export const empty = (): Tally => ({
  heard: 0,
  points: 0,
  signed: 0,
  absolute: 0,
});
export function tally(t: Tally, cents: number) {
  t.heard++;
  t.points += Math.max(0, 100 - Math.abs(cents));
  t.signed += cents;
  t.absolute += Math.abs(cents);
}
export const accuracy = (t: Tally) =>
  t.heard ? Math.round(t.points / t.heard) : null;
export const bias = (t: Tally) =>
  t.heard ? Math.round(t.signed / t.heard) : 0;
export const deviation = (t: Tally) =>
  t.heard ? Math.round(t.absolute / t.heard) : 0;
export const signed = (n: number) =>
  n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0";
export const tuning = (n: number) =>
  Math.abs(n) <= 15 ? "In tune" : n > 0 ? "Sharp" : "Flat";
export function passages(take: Take) {
  let j = 0;
  return take.segments.flatMap((s) => {
    const spb = 60 / s.bpm;
    return (take.score?.track ?? notes).flatMap((note, index) => {
      const at = s.at + Math.max(0, (note.start - s.beat) * spb);
      const end =
        s.at +
        Math.min(s.duration, (note.start + note.duration - s.beat) * spb);
      if (end - at < 0.00001) return [];
      const score = empty();
      while (j < take.frames.length && take.frames[j][0] < end) {
        const [t, c] = take.frames[j++];
        if (t >= at) tally(score, c);
      }
      return [
        {
          at,
          end,
          index,
          score,
          voice: take.score?.track[index],
          boundary: take.score?.boundaries[take.score.track[index].bar],
        },
      ];
    });
  });
}

// Recover continuous pitch from the target that was sounding at each timestamp.
// A semitone is one MIDI step. Keep the fractional step for vibrato and slides.
export function pitchRoll(
  sequence: ReturnType<typeof passages>,
  frames: Frame[],
  part: number,
) {
  const targets = sequence.map((p) => ({
    ...p,
    midi: p.voice ? tuned(p.voice) : notes[p.index].voices[part].midi,
  }));
  let low = Infinity,
    high = -Infinity;
  for (const p of targets) {
    low = Math.min(low, p.midi);
    high = Math.max(high, p.midi);
  }
  const trace: { time: number; midi: number; cents: number }[] = [];
  let i = 0;
  for (const [j, [time, raw]] of frames.entries()) {
    while (i < targets.length && targets[i].end <= time) i++;
    const target = targets[i];
    if (!target || time < target.at) continue;
    // Smooth only small fluctuations on the trace. Keep measured cents for
    // scores, avoid crossing gaps, and leave real note changes untouched.
    const prev = frames[j - 1],
      next = frames[j + 1];
    const smooth =
      prev &&
      next &&
      prev[0] >= target.at &&
      next[0] < target.end &&
      time - prev[0] < 0.065 &&
      next[0] - time < 0.065 &&
      Math.abs(prev[1] - raw) < 60 &&
      Math.abs(next[1] - raw) < 60;
    const cents = smooth ? Math.round((prev[1] + 4 * raw + next[1]) / 6) : raw;
    const midi = target.midi + cents / 100;
    low = Math.min(low, midi);
    high = Math.max(high, midi);
    trace.push({ time, midi, cents });
  }
  if (!targets.length) low = high = 60;
  const bottom = Math.round(low) - 1,
    top = Math.round(high) + 1;
  const extra = Math.max(0, 7 - (top - bottom));
  return {
    targets,
    trace,
    bottom: bottom - Math.floor(extra / 2),
    top: top + Math.ceil(extra / 2),
  };
}
