import { listen, copyBlock, prepare } from "../../../shared/audio/capture";

export function chirp(rate: number) {
  const len = Math.round(0.045 * rate);
  return Float32Array.from({ length: len }, (_, i) => {
    const t = i / rate;
    return (
      0.13 *
      Math.sin((Math.PI * i) / len) ** 2 *
      Math.sin(2 * Math.PI * t * (700 + 14500 * t))
    );
  });
}

// Match the sweep, allowing for gain and polarity changes in the acoustic path.
// Sample the correlation at about 8 kHz and search 600 ms after each emission.
export function estimate(input: Float32Array, rate: number, starts: number[]) {
  const pulse = chirp(rate),
    stride = Math.max(1, Math.floor(rate / 8000));
  let power = 0;
  for (let i = 0; i < pulse.length; i += stride) power += pulse[i] ** 2;
  const delays = starts
    .map((start) => {
      let peak = 0,
        lag = 0,
        quality = 0;
      for (let k = 0; k <= rate * 0.6; k += stride) {
        let dot = 0,
          energy = 0;
        for (let i = 0; i < pulse.length; i += stride) {
          const sample = input[start + k + i] ?? 0;
          dot += pulse[i] * sample;
          energy += sample * sample;
        }
        if (Math.abs(dot) > peak) {
          peak = Math.abs(dot);
          lag = k;
          quality = peak / Math.sqrt(energy * power);
        }
      }
      return quality > 0.36 && peak > power * 0.0005
        ? Math.round((lag * 1000) / rate)
        : NaN;
    })
    .sort((a, b) => a - b);
  if (!delays.every(Number.isFinite) || delays[2] - delays[0] > 15)
    throw Error(
      "No consistent echo. Hold the earpiece closer to the active microphone and retry in a quiet room.",
    );
  return delays[1];
}
export async function calibrate(
  ctx: AudioContext,
  input: AudioNode,
  signal: AbortSignal,
) {
  await prepare(ctx);
  signal.throwIfAborted();
  const rate = ctx.sampleRate;
  const pulse = chirp(rate),
    buf = ctx.createBuffer(1, pulse.length, rate);
  buf.getChannelData(0).set(pulse);
  const origin = Math.round(ctx.currentTime * rate);
  const starts = [0.45, 1.25, 2.05].map((t) => Math.round(rate * t));
  const data = new Float32Array(rate * 3);
  const stop = listen(ctx, input, (b) => copyBlock(b, origin, data));
  const sources = starts.map((at) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start((origin + at) / rate);
    return src;
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, 3000);
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true },
      );
    });
    return estimate(data, rate, starts);
  } finally {
    stop();
    sources.forEach((s) => {
      s.stop();
      s.disconnect();
    });
  }
}
