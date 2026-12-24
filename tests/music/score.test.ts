import { describe, expect, test } from "bun:test";
import { demo } from "@utantill/core/music";
import { tempoClock, tempoLabel } from "@utantill/core/tempo";
import {
  fromLegacy,
  playOrder,
  scoreProblem,
  unroll,
  TPQ,
  SCHEMA_VERSION,
  type Measure,
  type Note,
  type Score,
} from "@utantill/core/score";

const bar = TPQ * 4;
function score(measures: Partial<Measure>[], notes: Partial<Note>[] = []): Score {
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "T",
    composer: "",
    bpm: 100,
    throughs: 1,
    tempos: [],
    measures: measures.map((m, i) => ({
      id: "m" + i,
      label: String(i + 1),
      length: bar,
      ...(i ? {} : { time: { beats: 4, unit: 4 }, key: { fifths: 0, mode: "major" } }),
      ...m,
    })),
    parts: [
      {
        id: "P1",
        name: "Soprano",
        role: "voice",
        clef: "treble",
        voices: [
          {
            id: "V1",
            name: "Soprano",
            notes: notes.map((n, i) => ({
              id: "n" + i,
              m: 0,
              offset: 0,
              duration: bar,
              pitches: [{ step: "C", alter: 0, octave: 5 }],
              ...n,
            })),
          },
        ],
      },
    ],
  };
}
const ms = (s: Score) => playOrder(s).map((p) => p.m + 1);

describe("playOrder", () => {
  test("simple repeat with endings", () => {
    const s = score([{}, { repeatStart: true }, { ending: [1], repeatEnd: 2 }, { ending: [2] }, {}]);
    expect(ms(s)).toEqual([1, 2, 3, 2, 4, 5]);
    expect(playOrder(s).map((p) => p.pass)).toEqual([1, 1, 1, 2, 2, 1]);
  });
  test("three passes", () => {
    expect(ms(score([{ repeatEnd: 3 }, {}]))).toEqual([1, 1, 1, 2]);
  });
  test("D.C. al fine skips repeats", () => {
    const s = score([{}, { repeatEnd: 2, fine: true }, { jump: { to: "start", until: "fine" } }]);
    expect(ms(s)).toEqual([1, 2, 1, 2, 3, 1, 2]);
  });
  test("D.C. al fine stops inside a first ending", () => {
    const s = score([
      { repeatStart: true },
      { ending: [1], repeatEnd: 2, fine: true },
      { ending: [2] },
      { jump: { to: "start", until: "fine" } },
    ]);
    expect(ms(s)).toEqual([1, 2, 1, 3, 4, 1, 2]);
  });
  test("D.S. al coda", () => {
    const s = score([{}, { segno: true }, { toCoda: true }, { jump: { to: "segno", until: "coda" } }, { coda: true }]);
    expect(ms(s)).toEqual([1, 2, 3, 4, 2, 3, 5]);
  });
  test("throughs repeat the whole form", () => {
    const s = { ...score([{}, {}]), throughs: 2 };
    expect(playOrder(s).map((p) => [p.m, p.pass])).toEqual([
      [0, 1],
      [1, 1],
      [0, 2],
      [1, 2],
    ]);
  });
});

describe("tempo in played order", () => {
  const q = TPQ;
  type Marks = Score["tempos"];
  const tempos = (measures: Partial<Measure>[], marks: Marks, throughs = 1) =>
    unroll({ ...score(measures), tempos: marks, throughs }, { id: "x", revision: 1 }).tempos!.map((t) => [
      t.start,
      t.end,
      t.bpm,
    ]);
  const rit = (m: number): Marks[number] => ({ m, offset: 0, bpm: 60, ramp: bar });

  test("a repeat restores the tempo, and the last pass carries on", () => {
    expect(tempos([{}, { repeatEnd: 2 }, {}], [rit(1)])).toEqual([
      [4, 8, 60],
      [8, 8, 100],
      [12, 16, 60],
    ]);
  });
  test("each time through starts at the opening tempo", () => {
    expect(tempos([{}, {}], [rit(1)], 3)).toEqual([
      [4, 8, 60],
      [8, 8, 100],
      [12, 16, 60],
      [16, 16, 100],
      [20, 24, 60],
    ]);
  });
  test("a rit. in the first ending does not reach the second pass or the second ending", () => {
    // Measure 4 is repeated too, and was first reached at 100.
    const s = [{}, { ending: [1], repeatEnd: 2 }, { ending: [2] }, { repeatStart: true }, { repeatEnd: 2 }];
    expect(tempos(s, [rit(1)])).toEqual([
      [4, 8, 60],
      [8, 8, 100],
    ]);
  });
  test("D.S. restores the tempo at the segno, and the coda carries on", () => {
    const s: Partial<Measure>[] = [
      {},
      { segno: true, toCoda: true },
      { jump: { to: "segno", until: "coda" } },
      { coda: true },
    ];
    const marks: Marks = [
      { m: 0, offset: q, bpm: 80 },
      { m: 2, offset: 0, bpm: 120 },
    ];
    expect(tempos(s, marks)).toEqual([
      [1, 1, 80],
      [8, 8, 120],
      [12, 12, 80],
    ]);
  });
  test("a mark on the target measure is used as written", () => {
    expect(
      tempos(
        [{}, { repeatStart: true, repeatEnd: 2 }],
        [
          { m: 1, offset: 0, bpm: 80 },
          { m: 1, offset: q, bpm: 60 },
        ],
      ),
    ).toEqual([
      [4, 4, 80],
      [5, 5, 60],
      [8, 8, 80],
      [9, 9, 60],
    ]);
  });
  test("a ramp on the target measure starts from the restored tempo", () => {
    const s = { ...score([{ repeatEnd: 2 }]), tempos: [rit(0)] };
    const p = unroll(s, { id: "x", revision: 1 });
    expect(p.tempos).toEqual([
      { start: 0, end: 4, bpm: 60 },
      { start: 4, end: 4, bpm: 100 },
      { start: 4, end: 8, bpm: 60 },
    ]);
    expect(tempoLabel(p, 2)).toBe("♩ = 100 rit. → 60");
    const clock = tempoClock(p);
    expect([clock.bpm(4), clock.bpm(6), clock.time(8)]).toEqual([100, 80, 2 * clock.time(4)]);
  });
  test("a jump cuts a ramp short, and resumes one that ran into the target", () => {
    expect(tempos([{ repeatEnd: 2 }, {}], [{ m: 0, offset: 0, bpm: 60, ramp: 2 * bar }])).toEqual([
      [0, 4, 80],
      [4, 4, 100],
      [4, 12, 60],
    ]);
    expect(tempos([{}, { repeatStart: true, repeatEnd: 2 }], [{ m: 0, offset: 0, bpm: 60, ramp: 2 * bar }])).toEqual([
      [0, 8, 60],
      [8, 8, 80],
      [8, 12, 60],
    ]);
  });
});

describe("unroll", () => {
  test("verses follow passes and ties join unless a verse sings on them", () => {
    const s = score(
      [{ repeatEnd: 2 }, {}],
      [
        {
          m: 0,
          duration: bar / 2,
          tie: true,
          lyrics: { "1": { text: "a", syllabic: "single" }, "2": { text: "b", syllabic: "begin" } },
        },
        { m: 0, offset: bar / 2, duration: bar / 2, lyrics: { "2": { text: "c", syllabic: "end" } } },
        { m: 1, offset: 0, duration: bar },
      ],
    );
    const p = unroll(s, { id: "x", revision: 1 });
    expect(p.tracks[0].map((n) => [n.start, n.duration, n.word])).toEqual([
      [0, 4, "a"],
      [4, 2, "b-"],
      [6, 2, "c"],
      [8, 4, ""],
    ]);
    expect(p.writtenBars).toEqual([0, 0, 1]);
    expect(p.boundaries).toEqual([0, 4, 8, 12]);
  });
  test("tie into the next measure joins", () => {
    const s = score([{}, {}], [{ m: 0, tie: true }, { m: 1 }]);
    expect(unroll(s, { id: "x", revision: 1 }).tracks[0].map((n) => n.duration)).toEqual([8]);
  });
  test("a verse override changes the sung verse", () => {
    const s = {
      ...score(
        [{ repeatEnd: 2 }],
        [
          {
            lyrics: {
              "1": { text: "a", syllabic: "single" as const },
              "2": { text: "b", syllabic: "single" as const },
            },
          },
        ],
      ),
      verseMap: [{ m: 0, pass: 2, verse: 1 }],
    };
    expect(unroll(s, { id: "x", revision: 1 }).tracks[0].map((n) => n.word)).toEqual(["a", "a"]);
  });
});

describe("legacy", () => {
  test("demo converts and plays back identically", () => {
    const s = fromLegacy(demo);
    expect(scoreProblem(s)).toBe("");
    const p = unroll(s, { id: demo.id, revision: 1 });
    const strip = (t: typeof demo.tracks) =>
      t.map((tr) => tr.map((n) => [n.name, n.start, n.duration, n.word === "_" ? "" : n.word, n.bar]));
    expect(strip(p.tracks)).toEqual(strip(demo.tracks));
    expect(p.boundaries).toEqual(demo.boundaries);
  });
});

test("validation finds overlapping notes", () => {
  const s = score([{}], [{ duration: bar / 2 }, { offset: bar / 4, duration: bar / 4 }]);
  expect(scoreProblem(s)).toMatch(/overlap/);
});
