import { PitchDetector } from "pitchy";
import { copyBlock, listen, prepare } from "../../../shared/audio/capture";

// 800 ms leaves room for the full 0–600 ms calibration range without
// assigning an early syllable to the previous click.
export const beatSeconds = 0.8;
export const countInBeats = 4;
const median = (values: number[]) => {
  const sorted = values.slice().sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
};
export function recommend(delays: (number | null)[]) {
  const heard = delays.filter((v): v is number => v !== null);
  if (heard.length < 3)
    throw Error(
      "I couldn’t hear three separate notes. Sing four clear “da” sounds with a gap after each one.",
    );
  const center = median(heard);
  const consistent = heard.filter((d) => Math.abs(d - center) <= 65);
  if (
    consistent.length < 3 ||
    Math.max(...consistent) - Math.min(...consistent) > 100
  )
    throw Error(
      "Your attacks were too far apart from the beat pattern. Try again with four evenly spaced “da” sounds.",
    );
  const ms = Math.round(median(consistent));
  if (ms > 600)
    throw Error("Delay exceeded 600 ms. Try again or use a wired headset.");
  return { ms: Math.max(0, ms), heard: consistent.length };
}

// Find the start of each syllable using short energy windows, then check
// for sustained voicing so that headphone bleed and brief clicks are ignored.
export function singingDelays(
  samples: Float32Array,
  rate: number,
  firstBeat: number,
) {
  const hop = Math.round(0.005 * rate);
  const levels = Array.from(
    { length: Math.floor(samples.length / hop) },
    (_, i) => {
      let power = 0;
      for (let j = 0; j < hop; j++) power += samples[i * hop + j] ** 2;
      return Math.sqrt(power / hop);
    },
  );
  const first = Math.round(firstBeat / hop);
  const noise = median(levels.slice(Math.max(0, first - 400), first - 40));
  const detector = PitchDetector.forFloat32Array(2048);
  const delays: (number | null)[] = [];
  for (let beat = 0; beat < 4; beat++) {
    const target = firstBeat + beat * beatSeconds * rate;
    const start = Math.round((target - 0.14 * rate) / hop),
      end = Math.round((target + 0.66 * rate) / hop);
    // Use the loudest 60 ms to avoid setting the threshold from a single transient.
    const peak = levels.slice(start, end).sort((a, b) => b - a)[11];
    const threshold = Math.max(0.002, noise * 3.5, peak * 0.12);
    let onset: number | null = null;
    for (let i = start; i < end; i++) {
      if (
        levels[i] < threshold ||
        levels.slice(i - 10, i).filter((l) => l < threshold).length < 8
      )
        continue;
      let voiced = 0;
      for (let j = 0; j < 6; j++) {
        const frame = samples.subarray(
          (i + 4 * j) * hop,
          (i + 4 * j) * hop + 2048,
        );
        if (frame.length !== 2048 || levels[i + 4 * j] < threshold) continue;
        const [hz, confidence] = detector.findPitch(frame, rate);
        if (confidence > 0.75 && hz >= 65 && hz < 1050) voiced++;
      }
      if (voiced >= 3) {
        onset = Math.round((1000 * (i * hop - target)) / rate);
        break;
      }
    }
    delays.push(onset);
  }
  return delays;
}

export async function singTest(
  ctx: AudioContext,
  input: AudioNode,
  signal: AbortSignal,
  onBeat: (n: number) => void,
) {
  await prepare(ctx);
  signal.throwIfAborted();
  const rate = ctx.sampleRate;
  const start = ctx.currentTime + 0.3;
  const first = start + countInBeats * beatSeconds;
  const totalBeats = countInBeats + 4;
  // Use the count-in to measure room noise before the first syllable.
  const origin = Math.round(start * rate);
  const samples = new Float32Array(Math.ceil((totalBeats + 0.5) * beatSeconds * rate));
  const stop = listen(ctx, input, (block) => copyBlock(block, origin, samples));
  const clicks = Array.from({ length: totalBeats }, (_, i) => {
    const t = start + i * beatSeconds;
    const osc = ctx.createOscillator(),
      vol = ctx.createGain();
    osc.frequency.value = i % 4 ? 1320 : 1760;
    vol.gain.setValueAtTime(0, t);
    vol.gain.linearRampToValueAtTime(i < countInBeats ? 0.13 : 0.08, t + 0.002);
    vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    osc.connect(vol).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.045);
    return osc;
  });
  let timer = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      let last = -1;
      timer = window.setInterval(() => {
        const beat = Math.floor((ctx.currentTime - start) / beatSeconds);
        if (beat !== last && beat >= 0 && beat < totalBeats) {
          last = beat;
          onBeat(beat);
        }
        if (ctx.currentTime >= first + 4 * beatSeconds + 0.28) resolve();
      }, 20);
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
    return singingDelays(samples, rate, Math.round(first * rate) - origin);
  } finally {
    clearInterval(timer);
    stop();
    clicks.forEach((osc) => {
      osc.stop();
      osc.disconnect();
    });
  }
}
