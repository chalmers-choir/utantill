import type { Song, VoiceNote } from "./music";

export type KeySignature = { fifths: number; mode: "major" | "minor" };
export const cMajor: KeySignature = { fifths: 0, mode: "major" };
const tonics = {
  major: "C♭ G♭ D♭ A♭ E♭ B♭ F C G D A E B F♯ C♯".split(" "),
  minor: "A♭ E♭ B♭ F C G D A E B F♯ C♯ G♯ D♯ A♯".split(" "),
};
export const keys = (["major", "minor"] as const).flatMap((mode) =>
  tonics[mode].map((_, index) => ({ mode, fifths: index - 7 })),
);
export function keyName({ mode, fifths }: KeySignature) {
  return tonics[mode][fifths + 7] + " " + mode;
}

export function signatureSteps(fifths: number, bass: boolean) {
  const steps = fifths < 0 ? [4, 7, 3, 6, 2, 5, 1] : [8, 5, 9, 6, 3, 7, 4];
  return steps.slice(0, Math.abs(fifths)).map((step) => step - (bass ? 2 : 0));
}

type WrittenPitch = Pick<VoiceNote, "line" | "name" | "midi" | "explicit">;
const letters = "CDEFGAB";
const natural = [0, 2, 4, 5, 7, 9, 11];
export const signs = ["𝄫", "♭", "", "♯", "𝄪"];
export function notation(key: KeySignature) {
  const order = key.fifths < 0 ? "BEADGCF" : "FCGDAEB";
  const alterations = Array.from(letters, (letter) =>
    order.indexOf(letter) < Math.abs(key.fifths) ? Math.sign(key.fifths) : 0,
  );
  const pitchClasses = natural.map((n, i) => (n + alterations[i] + 12) % 12);
  function spell(note: WrittenPitch) {
    // Prefer the diatonic equivalent when a pitch is in the selected key.
    // Preserve the source spelling of chromatic tones.
    const degree = pitchClasses.indexOf(note.midi % 12);
    const sourceAlter = signs.indexOf(note.name.slice(1, -1)) - 2;
    if (note.explicit || degree < 0 || Math.abs(sourceAlter) === 2)
      return { line: note.line, name: note.name, alter: sourceAlter };
    const alter = alterations[degree];
    const octave = (note.midi - natural[degree] - alter) / 12 - 1;
    return { line: octave * 7 + degree, name: letters[degree] + signs[alter + 2] + octave, alter };
  }
  function staff(track: VoiceNote[]) {
    // Accidentals last to the barline, on this staff and in this octave only.
    const current = new Map<number, number>();
    function mark(note: WrittenPitch) {
      const { line, alter, name } = spell(note);
      const before = current.get(line) ?? alterations[line % 7];
      current.set(line, alter);
      return { line, name, accidental: before === alter ? "" : signs[alter + 2] || "♮" };
    }
    return track.map((n, i) => {
      if (n.bar !== track[i - 1]?.bar) current.clear();
      return { ...mark(n), extra: (n.extra ?? []).map((p) => mark(n.explicit ? { ...p, explicit: true } : p)) };
    });
  }
  return { spell, staff, alterations };
}

export function writtenPitch(line: number, alter: number) {
  const degree = line % 7,
    octave = Math.floor(line / 7);
  return {
    name: letters[degree] + signs[alter + 2] + octave,
    line,
    midi: (octave + 1) * 12 + natural[degree] + alter,
  };
}

type Keys = Pick<Song, "key" | "keyChanges">;
export function keyAt(song: Keys, bar: number) {
  let key = song.key ?? cMajor;
  for (const change of song.keyChanges ?? []) {
    if (change.bar > bar) break;
    key = change.key;
  }
  return key;
}

// Spell each run separately so the accidentals reset at a change of key.
export function writtenStaff(song: Keys, track: VoiceNote[]) {
  let start = 0;
  let key = song.key ?? cMajor;
  const symbols: ReturnType<ReturnType<typeof notation>["staff"]> = [];
  for (const change of song.keyChanges ?? []) {
    let end = start;
    while (end < track.length && track[end].bar < change.bar) end++;
    symbols.push(...notation(key).staff(track.slice(start, end)));
    start = end;
    key = change.key;
  }
  return symbols.concat(notation(key).staff(track.slice(start)));
}
