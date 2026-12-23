// A spelled pitch. MIDI number, staff line and display name are derived.
export const steps = ["C", "D", "E", "F", "G", "A", "B"] as const;
export type Step = (typeof steps)[number];
export type Pitch = { step: Step; alter: number; octave: number };

const natural = [0, 2, 4, 5, 7, 9, 11];
// Same glyphs as keySignature.signs, indexed by alter + 2.
const signs = ["𝄫", "♭", "", "♯", "𝄪"];
const ascii = ["bb", "b", "", "#", "##"];

export const stepIndex = (p: Pitch) => steps.indexOf(p.step);
export const midiOf = (p: Pitch) => (p.octave + 1) * 12 + natural[stepIndex(p)] + p.alter;
// Diatonic staff position: C0 = 0, each letter step adds one.
export const lineOf = (p: Pitch) => p.octave * 7 + stepIndex(p);
export const nameOf = (p: Pitch) => p.step + signs[p.alter + 2] + p.octave;
export const formatPitch = (p: Pitch) => p.step + ascii[p.alter + 2] + p.octave;

export function pitchFromLine(line: number, alter: number): Pitch {
  return { step: steps[((line % 7) + 7) % 7], alter, octave: Math.floor(line / 7) };
}

export function parsePitch(text: string): Pitch | undefined {
  const m = /^([A-G])(##|#|bb|b|n|𝄪|♯|♭|𝄫|♮)?(-?\d)$/.exec(text.trim());
  if (!m) return undefined;
  const sign = m[2] ?? "";
  const alter = { "##": 2, "𝄪": 2, "#": 1, "♯": 1, b: -1, "♭": -1, bb: -2, "𝄫": -2 }[sign] ?? 0;
  return { step: m[1] as Step, alter, octave: Number(m[3]) };
}

export const validPitch = (p: Pitch) =>
  steps.includes(p.step) &&
  Number.isInteger(p.alter) &&
  Math.abs(p.alter) <= 2 &&
  Number.isInteger(p.octave) &&
  p.octave >= 0 &&
  p.octave <= 8;

export const samePitch = (a: Pitch, b: Pitch) => a.step === b.step && a.alter === b.alter && a.octave === b.octave;

// The shape the playback and practice code reads.
export const legacyPitch = (p: Pitch) => ({ name: nameOf(p), midi: midiOf(p), line: lineOf(p) });
