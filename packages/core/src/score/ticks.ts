// Written time is stored in integer ticks. 10080 = 2⁵·3²·5·7 divides evenly
// for triplets, quintuplets, septuplets and 128th notes, so durations from
// any reasonable source stay exact. Convert to quarter notes only for audio.
export const TPQ = 10080;

export const quarters = (ticks: number) => ticks / TPQ;
export const ticks = (quarters: number) => Math.round(quarters * TPQ);

// MusicXML durations count `divisions` per quarter. Returns undefined when the
// value cannot be represented exactly.
export function fromDivisions(value: number, divisions: number) {
  const exact = (value * TPQ) / divisions;
  const whole = Math.round(exact);
  return Math.abs(exact - whole) < 1e-6 ? whole : undefined;
}

export function measureTicks(time: { beats: number; unit: number }) {
  return (time.beats * 4 * TPQ) / time.unit;
}
