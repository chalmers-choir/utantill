import type { Frame } from "@utantill/core/take";

// Pitch frames as Float32: the row width (2, or 3 when a split offset is
// present), then [time, cents(, offset)] per frame. NaN marks a missing offset.
export function encodeFrames(frames: Frame[]): Uint8Array {
  const width = frames.some((f) => f[2] !== undefined) ? 3 : 2;
  const values = new Float32Array(1 + frames.length * width);
  values[0] = width;
  frames.forEach((f, i) => {
    values.set(width === 3 ? [f[0], f[1], f[2] ?? NaN] : [f[0], f[1]], 1 + i * width);
  });
  return new Uint8Array(values.buffer);
}

export function decodeFrames(bytes: Uint8Array) {
  const aligned = new Uint8Array(bytes).buffer;
  const values = new Float32Array(aligned);
  const width = values[0];
  const frames: ([number, number] | [number, number, number])[] = [];
  for (let i = 1; i + width <= values.length; i += width) {
    const offset = width === 3 && !Number.isNaN(values[i + 2]) ? values[i + 2] : undefined;
    frames.push(offset === undefined ? [values[i], values[i + 1]] : [values[i], values[i + 1], offset]);
  }
  return frames;
}
