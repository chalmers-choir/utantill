import { PitchDetector } from "pitchy";
import { midiFor } from "@utantill/core/music";

export class LivePitch {
  // Keep about 45 ms of signal even on high sample rate audio interfaces.
  readonly samples: Float32Array<ArrayBuffer>;
  private detector: PitchDetector<Float32Array>;
  private previous: number | null = null;
  private last = 0;
  level = 0;
  constructor(rate = 48000) {
    const size = 2 ** Math.round(Math.log2(rate * 0.045));
    this.samples = new Float32Array(size);
    this.detector = PitchDetector.forFloat32Array(size);
  }

  read(input: AnalyserNode, rate: number, time: number) {
    const data = this.samples;
    input.getFloatTimeDomainData(data);
    // Remove DC bias before measuring power or correlation.
    let mean = 0,
      power = 0;
    for (const sample of data) mean += sample;
    mean /= data.length;
    for (let i = 0; i < data.length; i++) {
      data[i] -= mean;
      power += data[i] * data[i];
    }
    this.level = Math.min(1, 14 * Math.sqrt(power / data.length));
    const previous = time - this.last < 0.08 ? this.previous : null;
    this.last = time;
    this.previous = null;
    if (this.level < (previous === null ? 0.045 : 0.033)) return null;
    const [hz, clarity] = this.detector.findPitch(data, rate);
    if (!(hz >= 65 && hz < 1100)) return null;
    const midi = midiFor(hz);
    // A quieter continuation needs less evidence than a new pitch.
    const continuing = previous !== null && Math.abs(midi - previous) < 0.55;
    if (!(clarity >= (continuing ? 0.8 : 0.86))) return null;
    this.previous = midi;
    return midi;
  }
}
