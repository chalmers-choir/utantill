import { describe, expect, test } from "bun:test";
import { demo, type Song } from "@utantill/core/music";
import { tempoClock } from "@utantill/core/tempo";
import {
  TPQ,
  addVoice,
  attacks,
  blankScore,
  duplicateVoice,
  enterNote,
  extractDivisi,
  fillLyrics,
  findVoice,
  idMaker,
  letterPitch,
  pasteLyrics,
  playOrder,
  removeNote,
  removeVoice,
  renameVoice,
  scoreProblem,
  setDuration,
  setKey,
  setLyric,
  setMarks,
  setMeta,
  setPitch,
  setRole,
  setTempo,
  setTime,
  setVerseOverride,
  shiftLyrics,
  splitNote,
  spell,
  syllableText,
  transpose,
  underlay,
  unroll,
  nameOf,
  type Pitch,
  type Score,
} from "@utantill/core/score";
import { layoutScore } from "../../apps/web/src/features/practice/notation/engraving";

const q = TPQ;
const C5: Pitch = { step: "C", alter: 0, octave: 5 };
const notes = (s: Score, voice = "P1V1") => findVoice(s, voice).voice.notes;
const shape = (s: Score, voice = "P1V1") => notes(s, voice).map((n) => [n.m, n.offset / q, n.duration / q, !!n.tie]);
const words = (s: Score, verse = 1, voice = "P1V1") =>
  attacks(findVoice(s, voice).voice).map((n) => syllableText(n.lyrics?.[verse]));
// Four quarter notes C5 D5 E5 F5 in bar 1 of a blank SATB score.
function scale(): Score {
  let s = blankScore(4, { beats: 4, unit: 4 }, "SATB");
  for (const [i, step] of (["C", "D", "E", "F"] as const).entries())
    s = enterNote(s, "P1V1", { m: 0, offset: i * q }, q, { step, alter: 0, octave: 5 });
  return s;
}
const ok = (s: Score) => (expect(scoreProblem(s)).toBe(""), s);

describe("blank scores and ids", () => {
  test("SATB and TTBB blank scores are valid", () => {
    const s = ok(blankScore(8, { beats: 6, unit: 8 }, "TTBB"));
    expect(s.measures).toHaveLength(8);
    expect(s.measures[3].length).toBe(3 * q);
    expect(s.parts.map((p) => [p.name, p.clef])).toEqual([
      ["Tenor 1", "treble8"],
      ["Tenor 2", "treble8"],
      ["Bass 1", "bass"],
      ["Bass 2", "bass"],
    ]);
  });
  test("new ids never collide", () => {
    const make = idMaker(blankScore(2, { beats: 4, unit: 4 }, "SATB"));
    const ids = ["m", "P", "P1V", "n", "n"].map(make);
    expect(ids).toEqual(["m3", "P5", "P1V2", "n1", "n2"]);
  });
});

describe("pitch", () => {
  test("letters follow the key near the register, shifts respell in the key", () => {
    const f = { fifths: 1, mode: "major" } as const;
    expect(nameOf(letterPitch("f", f, 34))).toBe("F♯4");
    expect(nameOf(letterPitch("c", f, 34))).toBe("C5");
    expect(nameOf(letterPitch("b", f, 22))).toBe("B2");
    expect(nameOf(spell(70, { fifths: -1, mode: "major" }))).toBe("B♭4");
    expect(nameOf(spell(70, { fifths: 2, mode: "major" }))).toBe("A♯4");
    expect(nameOf(spell(66, { fifths: -6, mode: "major" }))).toBe("G♭4");
    let s = scale();
    const id = notes(s)[0].id;
    s = transpose(s, "P1V1", id, 1);
    expect(nameOf(notes(s)[0].pitches[0])).toBe("C♯5");
    s = transpose(s, "P1V1", id, -12);
    expect(nameOf(notes(s)[0].pitches[0])).toBe("C♯4");
    s = setPitch(s, "P1V1", id, { step: "D", alter: -1, octave: 4 }, true);
    expect(notes(s)[0].explicit).toBe(true);
    expect(notes(scale())[0].explicit).toBeUndefined();
  });
  test("a pitch change follows the whole tie", () => {
    let s = enterNote(blankScore(2, { beats: 4, unit: 4 }, "SATB"), "P1V1", { m: 0, offset: 3 * q }, 2 * q, C5);
    s = setPitch(ok(s), "P1V1", notes(s)[1].id, { step: "A", alter: 0, octave: 4 });
    expect(notes(ok(s)).map((n) => nameOf(n.pitches[0]))).toEqual(["A4", "A4"]);
  });
});

describe("rhythm", () => {
  test("entering into a rest stops at the next note and ties across barlines", () => {
    let s = blankScore(3, { beats: 4, unit: 4 }, "SATB");
    s = enterNote(s, "P1V1", { m: 1, offset: 2 * q }, q, C5);
    s = enterNote(s, "P1V1", { m: 0, offset: 2 * q }, 8 * q, C5);
    expect(shape(ok(s))).toEqual([
      [0, 2, 2, true],
      [1, 0, 2, false],
      [1, 2, 1, false],
    ]);
    expect(() => enterNote(s, "P1V1", { m: 1, offset: q }, q, C5)).toThrow();
  });
  test("lengthening covers following notes and ties over the barline; shortening leaves a rest", () => {
    let s = scale();
    const [c] = notes(s);
    s = ok(setDuration(s, "P1V1", c.id, 6 * q));
    expect(shape(s)).toEqual([
      [0, 0, 4, true],
      [1, 0, 2, false],
    ]);
    expect(notes(s)[0].id).toBe(c.id);
    s = ok(setDuration(s, "P1V1", c.id, q / 2));
    expect(shape(s)).toEqual([[0, 0, 0.5, false]]);
  });
  test("split, remove and undo by snapshot", () => {
    const before = scale();
    const frozen = JSON.stringify(before);
    let s = ok(splitNote(before, "P1V1", notes(before)[0].id));
    expect(shape(s).slice(0, 2)).toEqual([
      [0, 0, 0.5, false],
      [0, 0.5, 0.5, false],
    ]);
    s = ok(removeNote(s, "P1V1", notes(s)[2].id));
    expect(notes(s)).toHaveLength(4);
    expect(notes(s)[2].offset).toBe(2 * q);
    expect(JSON.stringify(before)).toBe(frozen);
  });
  test("removing the end of a tie removes the tie", () => {
    let s = enterNote(blankScore(2, { beats: 4, unit: 4 }, "SATB"), "P1V1", { m: 0, offset: 3 * q }, 2 * q, C5);
    s = ok(removeNote(s, "P1V1", notes(s)[1].id));
    expect(shape(s)).toEqual([[0, 3, 1, false]]);
  });
});

describe("lyrics", () => {
  test("underlay keeps hyphens with their syllable", () => {
    expect(underlay("Hö-ga   _\nber- gen")).toEqual(["Hö-", "ga", "_", "ber-", "gen"]);
  });
  test("paste sets syllabic and extenders per verse", () => {
    let s = scale();
    s = enterNote(s, "P1V1", { m: 1, offset: 0 }, q, C5);
    s = ok(pasteLyrics(s, "P1V1", notes(s)[0].id, 2, "Hal-le-lu-jah _"));
    expect(words(s, 2)).toEqual(["Hal-", "le-", "lu-", "jah_", ""]);
    expect(notes(s).map((n) => n.lyrics?.["2"]?.syllabic)).toEqual(["begin", "middle", "middle", "end", undefined]);
    expect(words(s, 1)).toEqual(["", "", "", "", ""]);
    expect(() => pasteLyrics(s, "P1V1", notes(s)[2].id, 1, "a b c d")).toThrow(/past the end/);
  });
  test("typing a syllable rehyphenates its neighbours", () => {
    let s = ok(pasteLyrics(scale(), "P1V1", notes(scale())[0].id, 1, "a b c d"));
    s = setLyric(s, "P1V1", notes(s)[1].id, 1, "b-");
    expect(notes(s).map((n) => n.lyrics?.["1"]?.syllabic)).toEqual(["single", "begin", "end", "single"]);
    s = setLyric(s, "P1V1", notes(s)[1].id, 1, "");
    expect(words(s)).toEqual(["a", "", "c", "d"]);
  });
  test("shift earlier and later within one verse", () => {
    let s = scale();
    const ids = notes(s).map((n) => n.id);
    s = pasteLyrics(s, "P1V1", ids[0], 1, "a b c d");
    s = pasteLyrics(s, "P1V1", ids[0], 2, "w x y z");
    expect(words(shiftLyrics(s, "P1V1", ids[1], 1, 1))).toEqual(["a", "", "b", "c"]);
    expect(words(shiftLyrics(s, "P1V1", ids[1], 1, -1))).toEqual(["a", "c", "d", ""]);
    expect(words(shiftLyrics(s, "P1V1", ids[1], 1, -1), 2)).toEqual(["w", "x", "y", "z"]);
  });
  test("fill blanks copies only at equal onsets", () => {
    let s = scale();
    s = pasteLyrics(s, "P1V1", notes(s)[0].id, 1, "a b c d");
    s = enterNote(s, "P2V1", { m: 0, offset: 0 }, q, C5);
    s = enterNote(s, "P2V1", { m: 0, offset: q }, q * 1.5, C5);
    s = enterNote(s, "P2V1", { m: 0, offset: q * 2.5 }, q * 1.5, C5);
    s = setLyric(s, "P2V1", notes(s, "P2V1")[0].id, 1, "mine");
    expect(words(ok(fillLyrics(s, "P2V1", "P1V1", 1)), 1, "P2V1")).toEqual(["mine", "b", ""]);
  });
  test("ties carry one syllable on their first note", () => {
    const s = enterNote(blankScore(2, { beats: 4, unit: 4 }, "SATB"), "P1V1", { m: 0, offset: 3 * q }, 2 * q, C5);
    expect(() => setLyric(s, "P1V1", notes(s)[1].id, 1, "x")).toThrow();
  });
});

describe("voices", () => {
  test("add, duplicate, rename, remove and roles", () => {
    let s = scale();
    const added = addVoice(s, "P1");
    expect(findVoice(added.score, added.id).part.id).toBe("P1");
    const dup = duplicateVoice(s, "P1V1");
    s = ok(dup.score);
    expect(s.parts.map((p) => p.name)).toEqual(["Soprano", "Soprano 2", "Alto", "Tenor", "Bass"]);
    expect(notes(s, dup.id).map((n) => n.pitches)).toEqual(notes(s).map((n) => n.pitches));
    s = ok(renameVoice(s, dup.id, "Descant"));
    expect(s.parts[1].name).toBe("Descant");
    s = ok(setRole(s, s.parts[1].id, "accompaniment"));
    expect(unroll(s, { id: "x", revision: 1 }).lines.map((l) => l.name)).toEqual(["Soprano", "Alto", "Tenor", "Bass"]);
    s = ok(removeVoice(s, dup.id));
    expect(s.parts).toHaveLength(4);
  });
  test("extracting a chord tone makes an aligned divisi voice in the same part", () => {
    let s = scale();
    s = setDuration(s, "P1V1", notes(s)[0].id, 2 * q);
    const ns = notes(s);
    s = {
      ...s,
      parts: s.parts.map((p, i) =>
        i
          ? p
          : {
              ...p,
              voices: [
                {
                  ...p.voices[0],
                  notes: ns.map((n, k) =>
                    k === 0
                      ? {
                          ...n,
                          pitches: [n.pitches[0], { step: "A", alter: 0, octave: 4 }],
                          lyrics: { "1": { text: "la", syllabic: "single" } },
                        }
                      : n,
                  ),
                },
              ],
            },
      ),
    };
    const { score, id } = extractDivisi(ok(s), "P1V1");
    ok(score);
    expect(score.parts[0].voices.map((v) => v.id)).toEqual(["P1V1", id]);
    expect(notes(score)[0].pitches).toHaveLength(1);
    expect(notes(score, id).map((n) => [n.offset, n.duration, nameOf(n.pitches[0]), n.lyrics?.["1"]?.text])).toEqual([
      [0, 2 * q, "A4", "la"],
    ]);
    expect(unroll(score, { id: "x", revision: 1 }).lines.map((l) => l.divisi)).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(() => extractDivisi(score, id)).toThrow();
  });
});

describe("measures and form", () => {
  test("key changes apply from a measure and can be removed", () => {
    let s = setKey(scale(), 2, { fifths: 2, mode: "major" });
    expect(s.measures[2].key).toEqual({ fifths: 2, mode: "major" });
    expect(setKey(s, 2).measures[2].key).toBeUndefined();
    expect(setKey(s, 1, { fifths: 0, mode: "major" }).measures[1].key).toBeUndefined();
    expect(() => setKey(s, 0)).toThrow();
    expect(notes(s)).toEqual(notes(scale()));
  });
  test("a time change resizes full measures until the next change", () => {
    let s = setTime(blankScore(4, { beats: 4, unit: 4 }, "SATB"), 1, { beats: 3, unit: 4 });
    s = setTime(s, 3, { beats: 4, unit: 4 });
    expect(ok(s).measures.map((m) => m.length / q)).toEqual([4, 3, 3, 4]);
    expect(setTime(s, 3).measures.map((m) => m.length / q)).toEqual([4, 3, 3, 3]);
    expect(scoreProblem(setTime(scale(), 0, { beats: 2, unit: 4 }))).toMatch(/barline/);
  });
  test("repeats, voltas and jumps change the play order", () => {
    let s = blankScore(5, { beats: 4, unit: 4 }, "SATB");
    s = setMarks(s, 1, { repeatStart: true });
    s = setMarks(s, 2, { ending: [1], repeatEnd: 2 });
    s = setMarks(s, 3, { ending: [2], fine: true });
    s = setMarks(s, 4, { jump: { to: "start", until: "fine" } });
    expect(playOrder(ok(s)).map((p) => p.m)).toEqual([0, 1, 2, 1, 3, 4, 0, 1, 3]);
    s = setMarks(s, 2, { ending: [], repeatEnd: undefined });
    expect(s.measures[2]).toEqual({ id: "m3", label: "3", length: 4 * q });
    expect(scoreProblem(setMarks(s, 4, { jump: { to: "segno", until: "end" } }))).toMatch(/segno/);
  });
  test("verse overrides choose the verse sung on a pass", () => {
    let s = setMarks(scale(), 0, { repeatEnd: 2 });
    s = pasteLyrics(s, "P1V1", notes(s)[0].id, 1, "a");
    s = pasteLyrics(s, "P1V1", notes(s)[0].id, 2, "b");
    s = ok(setVerseOverride(s, 0, 2, 1));
    expect(
      unroll(s, { id: "x", revision: 1 })
        .tracks[0].filter((n) => n.word)
        .map((n) => n.word),
    ).toEqual(["a", "a"]);
    expect(setVerseOverride(s, 0, 2).verseMap).toBeUndefined();
  });
  test("tempo marks with ramps, a tempo and removal", () => {
    let s = setTempo(scale(), { m: 1, offset: 0 }, { bpm: 60, ramp: 4 * q });
    s = setTempo(s, { m: 0, offset: q }, { bpm: 100 });
    s = setTempo(s, { m: 3, offset: 0 }, { bpm: s.bpm });
    expect(ok(s).tempos.map((t) => [t.m, t.offset / q, t.bpm, (t.ramp ?? 0) / q])).toEqual([
      [0, 1, 100, 0],
      [1, 0, 60, 4],
      [3, 0, 88, 0],
    ]);
    expect(unroll(s, { id: "x", revision: 1 }).tempos).toEqual([
      { start: 1, end: 1, bpm: 100 },
      { start: 4, end: 8, bpm: 60 },
      { start: 12, end: 12, bpm: 88 },
    ]);
    expect(setTempo(s, { m: 1, offset: 0 }).tempos).toHaveLength(2);
  });
  test("metadata", () => {
    const s = ok(setMeta(scale(), { title: "Ave", composer: "", bpm: 72, throughs: 2 }));
    expect([s.title, s.bpm, s.throughs]).toEqual(["Ave", 72, 2]);
    expect(setMeta(s, { lyricist: "X" }).lyricist).toBe("X");
  });
});

const ramps: Song = {
  ...demo,
  id: "ramps",
  bpm: 120,
  tempos: [
    { start: 1, end: 5, bpm: 60 },
    { start: 6, end: 9, bpm: 150 },
    { start: 10, end: 10, bpm: 120 },
  ],
};
test("rit., accel. and immediate changes integrate and invert at different rehearsal speeds", () => {
  const clock = tempoClock(ramps);
  expect(clock.bpm(3)).toBe(90);
  expect(clock.bpm(5.8)).toBe(60);
  expect(clock.bpm(8)).toBe(120);
  expect(clock.bpm(10)).toBe(120);
  expect(Math.abs(clock.time(5) - (0.5 + 4 * Math.log(2)))).toBeLessThan(1e-10);
  const slow = tempoClock(ramps, 60);
  for (let b = 0; b < 16; b += 0.125) {
    expect(Math.abs(clock.beat(clock.time(b)) - b)).toBeLessThan(1e-9);
    expect(Math.abs(slow.time(b) - clock.time(b) * 2)).toBeLessThan(1e-9);
  }
});
test("tied fragments cross barlines with one lyric and one scoring target", () => {
  const note = { ...demo.tracks[0][0], start: 3, duration: 3.5 };
  const layout = layoutScore({ ...demo, tracks: [[note]] }, 80);
  expect(layout.notes[0].map((n) => [n.start, n.duration, n.tie, n.word, n.index])).toEqual([
    [3, 1, true, note.word, 0],
    [4, 2, true, "", 0],
    [6, 0.5, false, "", 0],
  ]);
});
