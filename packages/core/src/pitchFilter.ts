import {
  accuracy,
  empty,
  passages,
  matchSplit,
  tally,
  type Frame,
  type Take,
} from "./take";

// An octave can be real. Only discard it if a nearby sample returns to
// the previous pitch, within the same note and uninterrupted passage.
const adjacent = (a: Frame, b: Frame) => b[0] - a[0] <= 0.075;
export class PitchFilter {
  private last?: Frame;
  private pending?: Frame;
  private note = -1;
  constructor(private accept: (note: number, frame: Frame) => void) {}
  flush() {
    if (this.pending) this.accept(this.note, this.pending);
    this.last = this.pending = undefined;
  }
  push(note: number, frame: Frame) {
    if (note !== this.note) this.flush();
    this.note = note;
    if (this.pending && this.last) {
      if (
        !adjacent(this.pending, frame) ||
        Math.abs(frame[1] - this.last[1]) > 70
      ) {
        this.accept(note, this.pending);
        this.last = this.pending;
      }
      this.pending = undefined;
    }
    const prev = this.last;
    if (
      prev &&
      adjacent(prev, frame) &&
      Math.abs(Math.abs(frame[1] - prev[1]) - 1200) <= 110
    ) {
      this.pending = frame;
      return prev[1];
    }
    this.accept(note, frame);
    this.last = frame;
    // Dampen slight jitter on the live tuner only.
    if (prev && adjacent(prev, frame) && Math.abs(prev[1] - frame[1]) < 60)
      return Math.round((prev[1] + 4 * frame[1]) / 5);
    return frame[1];
  }
}

// Apply the same guard to old sessions without rewriting their stored data.
export function cleanSession<
  T extends { take: Take | null; accuracy: number | null },
>(session: T): T {
  const { take } = session;
  if (!take?.frames.length) return session;
  const frames: Frame[] = [];
  const filter = new PitchFilter((_, frame) => frames.push(frame));
  const sequence = passages(take);
  let cursor = 0;
  let adjusted = false;
  for (const frame of take.frames) {
    while (cursor < sequence.length && frame[0] >= sequence[cursor].end)
      cursor++;
    const current = sequence[cursor];
    const matched = current && frame[0] >= current.at ? matchSplit(current.voice, frame) : frame;
    if (matched !== frame) adjusted = true;
    filter.push(cursor, matched);
  }
  filter.flush();
  if (!adjusted && frames.length === take.frames.length) return session;
  const score = empty();
  for (const [, c] of frames) tally(score, c);
  return { ...session, take: { ...take, frames }, accuracy: accuracy(score) };
}
