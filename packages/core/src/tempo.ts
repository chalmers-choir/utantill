// Positions are quarter notes. A zero-length change is a new metronome mark.
// Ramps interpolate BPM in score space and hold the target until the next mark.
export type TempoChange = { start: number; end: number; bpm: number };
export type Timing = { bpm: number; tempos?: TempoChange[] };

export function tempoClock(score: Timing, playback = score.bpm) {
  const scale = playback / score.bpm;
  const spans = [{ beat: 0, time: 0, bpm: playback, slope: 0 }];
  type Span = (typeof spans)[number];
  function seconds(span: Span, beat: number) {
    const d = beat - span.beat;
    return span.time + (span.slope ? (60 * Math.log1p((d * span.slope) / span.bpm)) / span.slope : (d * 60) / span.bpm);
  }
  for (const { start, end, bpm } of score.tempos ?? []) {
    const last = spans.at(-1)!;
    const target = bpm * scale;
    if (end > start) {
      spans.push({
        beat: start,
        time: seconds(last, start),
        bpm: last.bpm,
        slope: (target - last.bpm) / (end - start),
      });
    }
    spans.push({ beat: end, time: seconds(spans.at(-1)!, end), bpm: target, slope: 0 });
  }
  function find(key: "time" | "beat", value: number) {
    let lo = 0,
      hi = spans.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (spans[mid][key] <= value) lo = mid;
      else hi = mid;
    }
    return spans[lo];
  }
  return {
    time: (beat: number) => seconds(find("beat", beat), beat),
    beat(time: number) {
      const s = find("time", time);
      const t = (time - s.time) / 60;
      return s.beat + s.bpm * (s.slope ? Math.expm1(s.slope * t) / s.slope : t);
    },
    bpm(beat: number) {
      const s = find("beat", beat);
      return s.bpm + (beat - s.beat) * s.slope;
    },
  };
}

export function tempoLabel(score: Timing, index: number) {
  const m = score.tempos![index];
  const last = score.tempos![index - 1];
  const previous = last?.bpm ?? score.bpm;
  if (m.start === m.end) return "♩ = " + m.bpm;
  // A ramp may start where the tempo was just set. They share one label.
  const from = last?.start === m.start ? `♩ = ${previous} ` : "";
  return from + (m.bpm < previous ? "rit." : "accel.") + " → " + m.bpm;
}
