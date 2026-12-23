import { tempoClock, type Timing } from "./tempo";
import { barAt, noteIndex, notes, tuned, type VoiceNote } from "./music";
import type { Performance } from "./score/unroll";
// Stored frames are relative to the primary pitch. In memory, keep the
// matched split offset so a corrected score still plots at the sung pitch.
export type Frame = [time: number, cents: number, splitOffset?: number];

export function closestPitch(note: VoiceNote, cents: number) {
  let pitch: Pick<VoiceNote, "name" | "line" | "midi"> = note;
  let offset = 0;
  for (const candidate of note.extra ?? []) {
    const delta = (candidate.midi - note.midi) * 100 - note.cents;
    if (Math.abs(cents - delta) < Math.abs(cents - offset)) {
      offset = delta;
      pitch = candidate;
    }
  }
  return { pitch, offset };
}

export function matchSplit(note: VoiceNote | undefined, frame: Frame): Frame {
  if (!note?.extra?.length || frame[2] !== undefined) return frame;
  const [time, raw] = frame;
  const { offset } = closestPitch(note, raw);
  return offset ? [time, raw - offset, offset] : frame;
}

// A divisi voice with its own rhythm is a separate playback line. Scoring
// the main voice of a part merges its divisi lines in as split targets at
// their boundaries, so a singer may take either pitch. A divisi line chosen
// on its own is scored alone.
export function scoringTrack(song: Pick<Performance, "tracks" | "lines" | "boundaries">, part: number) {
  const main = song.tracks[part];
  const line = song.lines?.[part];
  const splits =
    !line || line.divisi
      ? []
      : song.lines
          .flatMap((l, i) => (l.divisi && l.part === line.part ? [song.tracks[i]] : []))
          .filter((t) => t.length);
  if (!splits.length) return main;
  const lines = [main, ...splits];
  const edges = new Set<number>();
  for (const line of lines)
    for (const n of line) {
      edges.add(n.start);
      edges.add(n.start + n.duration);
    }
  const times = [...edges].sort((a, b) => a - b);
  const result: VoiceNote[] = [];
  for (let i = 0; i + 1 < times.length; i++) {
    const start = times[i],
      duration = times[i + 1] - start;
    if (duration < 0.00001) continue;
    const active = lines.map((line) => line[noteIndex(line, start)]).filter((n) => n && n.start <= start + 1e-7);
    const [first, ...others] = active;
    if (!first) continue;
    const extra = [...(first.extra ?? [])];
    for (const n of others) {
      extra.push({ name: n.name, line: n.line, midi: n.midi }, ...(n.extra ?? []));
    }
    result.push({ ...first, bar: barAt(song, start), start, duration, extra });
  }
  return result;
}

export type Segment = {
  at: number;
  beat: number;
  bpm: number;
  duration: number;
};
export type Take = {
  clientId?: string;
  score?: {
    id: string;
    revision: number;
    title: string;
    timing?: Timing;
    voices?: string[];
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
export const accuracy = (t: Tally) => (t.heard ? Math.round(t.points / t.heard) : null);
export const bias = (t: Tally) => (t.heard ? Math.round(t.signed / t.heard) : 0);
export const deviation = (t: Tally) => (t.heard ? Math.round(t.absolute / t.heard) : 0);
export const signed = (n: number) => (n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0");
export const tuning = (n: number) => (Math.abs(n) <= 15 ? "In tune" : n > 0 ? "Sharp" : "Flat");
export function passages(take: Take) {
  const track = take.score?.track ?? notes;
  const result: {
    at: number;
    end: number;
    index: number;
    score: Tally;
    voice: VoiceNote | undefined;
    boundary: number | undefined;
  }[] = [];
  let j = 0;
  let previousBpm: number | undefined;
  let clock: ReturnType<typeof tempoClock> | undefined;
  for (const s of take.segments) {
    if (!clock || previousBpm !== s.bpm) {
      clock = tempoClock(take.score?.timing ?? s, s.bpm);
      previousBpm = s.bpm;
    }
    const origin = clock.time(s.beat);
    // A seek can land inside a sustained note. Visit only the played interval.
    const first = take.score ? noteIndex(take.score.track, s.beat) : 0;
    for (let index = first; index < track.length; index++) {
      const note = track[index];
      const start = clock.time(note.start) - origin;
      if (start >= s.duration) break;
      const at = s.at + Math.max(0, start);
      const end = s.at + Math.min(s.duration, clock.time(note.start + note.duration) - origin);
      if (end - at < 0.00001) continue;
      const score = empty();
      while (j < take.frames.length && take.frames[j][0] < end) {
        const [t, c] = take.frames[j++];
        if (t >= at) tally(score, c);
      }
      const voice = take.score?.track[index];
      result.push({ at, end, index, score, voice, boundary: voice && take.score?.boundaries[voice.bar] });
    }
  }
  return result;
}

// Recover continuous pitch from the target that was sounding at each timestamp.
// A semitone is one MIDI step. Keep the fractional step for vibrato and slides.
export function pitchRoll(sequence: ReturnType<typeof passages>, frames: Frame[], part: number) {
  const targets = sequence.map((p) => ({
    ...p,
    midi: p.voice ? tuned(p.voice) : notes[p.index].voices[part].midi,
  }));
  let low = Infinity,
    high = -Infinity;
  for (const p of targets) {
    low = Math.min(low, p.midi);
    high = Math.max(high, p.midi);
    for (const pitch of p.voice?.extra ?? []) {
      low = Math.min(low, pitch.midi);
      high = Math.max(high, pitch.midi);
    }
  }
  const trace: { time: number; midi: number; cents: number }[] = [];
  let i = 0;
  for (const [j, [time, raw, offset]] of frames.entries()) {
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
      prev[2] === offset &&
      next[2] === offset &&
      prev[0] >= target.at &&
      next[0] < target.end &&
      time - prev[0] < 0.065 &&
      next[0] - time < 0.065 &&
      Math.abs(prev[1] - raw) < 60 &&
      Math.abs(next[1] - raw) < 60;
    const cents = smooth ? Math.round((prev[1] + 4 * raw + next[1]) / 6) : raw;
    const midi = target.midi + ((offset ?? 0) + cents) / 100;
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
