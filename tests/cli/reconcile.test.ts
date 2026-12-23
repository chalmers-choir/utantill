import { describe, expect, test } from "bun:test";
import { applyChangeset, buildPlan, ChangesetError, planSchema, type Changeset } from "@utantill/core/changeset";
import { demo } from "@utantill/core/music";
import { dumpScore, formatDuration, measureTokens, parseDuration, parseWords } from "@utantill/core/notation";
import {
  fromLegacy,
  playOrder,
  SCHEMA_VERSION,
  TPQ,
  type Measure,
  type Note,
  type Score,
  type Syllable,
} from "@utantill/core/score";
import { compare, planText } from "../../apps/cli/src/report";

const q = TPQ;
const C = (octave = 4) => ({ step: "C" as const, alter: 0, octave });
const sing = (...verses: (string | undefined)[]): Record<string, Syllable> =>
  Object.fromEntries(verses.flatMap((t, i) => (t ? [[String(i + 1), { text: t, syllabic: "single" as const }]] : [])));

// Four 2/4 bars: |: 1 2 :| with two verses under the repeat, then 3.
function hymn(): Score {
  const measures: Measure[] = [
    {
      id: "m1",
      label: "1",
      length: 2 * q,
      time: { beats: 2, unit: 4 },
      key: { fifths: 1, mode: "major" },
      repeatStart: true,
    },
    { id: "m2", label: "2", length: 2 * q, repeatEnd: 2 },
    { id: "m3", label: "3", length: 2 * q },
  ];
  const note = (id: string, m: number, offset: number, duration: number, lyrics?: Record<string, Syllable>): Note => ({
    id,
    m,
    offset,
    duration,
    pitches: [{ step: "G", alter: 0, octave: 4 }],
    ...(lyrics ? { lyrics } : {}),
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Hymn",
    composer: "Anon",
    bpm: 90,
    throughs: 1,
    tempos: [{ m: 0, offset: 0, bpm: 90 }],
    measures,
    parts: [
      {
        id: "P1",
        name: "Soprano",
        role: "voice",
        clef: "treble",
        voices: [
          {
            id: "S",
            name: "Soprano",
            notes: [
              note("a", 0, 0, q, sing("Day", "Night")),
              note("b", 0, q, q, sing("falls", "comes")),
              note("c", 1, 0, 2 * q, sing("home", "home")),
              note("d", 2, 0, q, { "1": { text: "A", syllabic: "begin" } }),
              note("e", 2, q, q, { "1": { text: "men", syllabic: "end" } }),
            ],
          },
          { id: "S2", name: "Soprano 2", notes: [note("f", 1, 0, 2 * q)] },
        ],
      },
      {
        id: "P2",
        name: "Piano",
        role: "accompaniment",
        clef: "bass",
        voices: [
          {
            id: "L",
            name: "Left hand",
            notes: [{ id: "g", m: 0, offset: 0, duration: 2 * q, pitches: [C(3), { step: "G", alter: 0, octave: 3 }] }],
          },
        ],
      },
    ],
  };
}
const meta = { id: "hymn", revision: 3 };
const changeset = (changes: Changeset["changes"]): Changeset => ({ song: "hymn", revision: 3, changes });
const soprano = (s: Score) => s.parts[0].voices[0].notes;

describe("durations", () => {
  test("named, dotted and tuplet durations round-trip in ticks", () => {
    for (const [text, ticks] of [
      ["q", q],
      ["h.", 3 * q],
      ["e..", (7 * q) / 8],
      ["1/3", q / 3],
      ["5", 5 * q],
      ["x", q / 16],
    ] as const) {
      expect(parseDuration(text)).toBe(ticks);
      expect(formatDuration(ticks)).toBe(text);
    }
    expect(parseDuration("1/11")).toBeUndefined();
    expect(parseDuration("z")).toBeUndefined();
  });
});

describe("dumpScore", () => {
  test("lists the demo by written bar with one words line per verse", () => {
    const text = dumpScore(fromLegacy(demo), { id: "demo", revision: 1 });
    expect(text).toContain("# song: demo  revision: 1");
    expect(text).toContain("# form: 1-16");
    expect(text).toMatch(
      /\nbar 1 · 4\/4 · key C major\n  Soprano\s+notes\s+E4\/q E4\/q F4\/q G4\/q\n\s+words v1\s+Joy- ful, joy- ful,/,
    );
  });

  test("shows form marks, the played order, divisi and accompaniment", () => {
    const text = dumpScore(hymn(), meta);
    expect(text).toContain("# form: 1-2, 1-3");
    expect(text).toContain("# voices: Soprano | Soprano 2 (divisi) | Left hand (accompaniment)");
    expect(text).toContain("bar 1 · 2/4 · key G major · |: · tempo 90");
    expect(text).toContain("bar 2 · 2/4 · :|");
    expect(text).toMatch(/words v1\s+Day falls\n\s+words v2\s+Night comes/);
    expect(text).toMatch(/Left hand \(accompaniment\)\s+notes\s+\[C3 G3\]\/h/);
    // Divisi voices appear only where they sing.
    expect(text.match(/Soprano 2/g)).toHaveLength(2);
    expect(text).toMatch(/bar 3[^\n]*\n\s+Soprano\s+notes\s+G4\/q G4\/q\n\s+words v1\s+A- men/);
  });

  test("repeated labels are addressed by index", () => {
    const score = hymn();
    score.measures[2].label = "2";
    expect(dumpScore(score, meta)).toContain("bar #3 (printed 2)");
    expect(() => applyChangeset(score, changeset([{ why: "x", bars: "2", voices: "Soprano", notes: "G4/h" }]))).toThrow(
      /appears 2 times.*#2, #3/,
    );
    const { score: next } = applyChangeset(
      score,
      changeset([{ why: "x", bars: "#3", voices: "Soprano", notes: "A4/h" }]),
    );
    expect(soprano(next).at(-1)!.pitches[0].step).toBe("A");
  });

  test("words tokens mark continuation, extenders and no syllable", () => {
    const tokens = measureTokens({ id: "m", label: "1", length: 3 * q }, [
      { id: "a", m: 0, offset: 0, duration: q, pitches: [C()], lyrics: { "1": { text: "Glo", syllabic: "begin" } } },
      {
        id: "b",
        m: 0,
        offset: q,
        duration: q,
        pitches: [C()],
        tie: true,
        lyrics: { "1": { text: "ry", syllabic: "end", extend: true } },
      },
      { id: "c", m: 0, offset: 2 * q, duration: q, pitches: [C()] },
    ]);
    expect(tokens).toEqual({ notes: ["C4/q", "C4/q~", "C4/q"], words: { "1": ["Glo-", "ry__", "_"] } });
    expect(parseWords("Glo-ry__ _ a‿e")).toEqual([
      { text: "Glo", continues: true, extend: false },
      { text: "ry", continues: false, extend: true },
      undefined,
      { text: "a e", continues: false, extend: false },
    ]);
  });
});

describe("applyChangeset", () => {
  test("replaces a voice's notes in a written bar and keeps lyrics by onset", () => {
    const before = hymn();
    const { score, changes } = applyChangeset(
      before,
      changeset([
        { why: "PDF bar 1", bars: 1, voices: "soprano", notes: "F#4/e. G4/s A4/q~" },
        { why: "PDF bar 2", bars: 2, voices: "Soprano", notes: "A4/h" },
      ]),
    );
    const notes = soprano(score).filter((n) => n.m === 0);
    expect(notes.map((n) => [n.offset, n.duration])).toEqual([
      [0, 0.75 * q],
      [0.75 * q, 0.25 * q],
      [q, q],
    ]);
    expect(notes[0].id).toBe("a");
    expect(notes[0].lyrics).toEqual(sing("Day", "Night"));
    expect(notes[2].lyrics).toEqual(sing("falls", "comes"));
    expect(notes[1].lyrics).toBeUndefined();
    expect(notes[2].tie).toBe(true);
    expect(changes).toEqual(["soprano · bars 1 · notes: PDF bar 1", "Soprano · bars 2 · notes: PDF bar 2"]);
    // The input is not changed.
    expect(soprano(before)).toHaveLength(5);
  });

  test("sets words for one verse with bar checks and resolves syllables", () => {
    const { score } = applyChangeset(
      hymn(),
      changeset([{ why: "verse 2", bars: "1-2", voices: "Soprano", verse: 2, words: "Dark- ness | falls__" }]),
    );
    const v2 = soprano(score)
      .slice(0, 3)
      .map((n) => n.lyrics?.["2"]);
    expect(v2).toEqual([
      { text: "Dark", syllabic: "begin" },
      { text: "ness", syllabic: "end" },
      { text: "falls", syllabic: "single", extend: true },
    ]);
    expect(soprano(score)[0].lyrics?.["1"]?.text).toBe("Day");
  });

  test("clearing a syllable fixes the next one", () => {
    const { score } = applyChangeset(
      hymn(),
      changeset([{ why: "x", bars: 3, voices: "Soprano", verse: 1, words: "_ men" }]),
    );
    expect(
      soprano(score)
        .slice(3)
        .map((n) => n.lyrics?.["1"]),
    ).toEqual([undefined, { text: "men", syllabic: "single" }]);
    const joined = applyChangeset(
      hymn(),
      changeset([{ why: "x", bars: 2, voices: "Soprano", verse: 1, words: "home-" }]),
    );
    expect(soprano(joined.score)[3].lyrics?.["1"]).toEqual({ text: "A", syllabic: "middle" });
  });

  test("changes form marks and verse passes", () => {
    const { score } = applyChangeset(
      hymn(),
      changeset([
        { why: "repeat three times", bars: 2, form: { repeatEnd: 3 } },
        { why: "third time sings verse 1", bars: "1-2", sing: [{ pass: 3, verse: 1 }] },
      ]),
    );
    expect(playOrder(score).map((p) => p.m)).toEqual([0, 1, 0, 1, 0, 1, 2]);
    expect(score.verseMap).toHaveLength(2);
    const removed = applyChangeset(
      score,
      changeset([{ why: "no repeat", bars: "1-2", form: { repeatStart: false, repeatEnd: null }, sing: [] }]),
    );
    expect(playOrder(removed.score).map((p) => p.m)).toEqual([0, 1, 2]);
    expect(removed.score.verseMap).toBeUndefined();
  });

  test("refuses changes that do not fit, with the change and bar", () => {
    const fails = (changes: Changeset["changes"], pattern: RegExp) => {
      try {
        applyChangeset(hymn(), changeset(changes));
        throw new Error("did not fail");
      } catch (err) {
        expect(err).toBeInstanceOf(ChangesetError);
        expect((err as Error).message).toMatch(pattern);
      }
    };
    fails([{ why: "x", bars: 1, voices: "Alto", notes: "G4/h" }], /Change 1 .*Unknown voice “Alto”/);
    fails([{ why: "x", bars: 1, voices: "Soprano", notes: "G4/q" }], /bar 1: the bar adds up to q but should be h/);
    fails(
      [{ why: "x", bars: "1-2", voices: "Soprano", notes: "G4/h" }],
      /1 bar\(s\) between \| but the change covers 2/,
    );
    fails([{ why: "x", bars: 1, voices: "Soprano", notes: "H4/h" }], /cannot read pitch “H4”/);
    fails([{ why: "x", bars: 1, voices: "Soprano", verse: 1, words: "one" }], /2 note\(s\) but 1 word token/);
    fails([{ why: "x", bars: 9, voices: "Soprano", notes: "G4/h" }], /No printed bar 9/);
    fails([{ why: "x", bars: 1, voices: "Soprano", notes: "G4/q A4/q~" }], /invalid: .*tie joins different pitches/);
    fails([{ why: "x", bars: 1, voices: "Soprano", words: "a b" } as never], /words need a verse/);
  });
});

describe("plans", () => {
  test("record the changeset, revision and a diff by written bar", () => {
    const plan = buildPlan(
      hymn(),
      meta,
      changeset([
        { why: "PDF p. 1", bars: 2, voices: ["Soprano", "Soprano 2"], notes: "A4/h" },
        { why: "PDF p. 1", bars: 1, voices: "Soprano", verse: 2, words: "Night falls" },
        { why: "PDF p. 1", bars: 3, form: { fine: true } },
      ]),
      "https://example.test",
    );
    expect(planSchema.parse(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    expect(plan.revision).toBe(3);
    expect(plan.diff.map((d) => [d.bar, d.voice])).toEqual([
      ["1", "Soprano"],
      ["2", "Soprano"],
      ["2", "Soprano 2"],
      ["3", "form"],
    ]);
    expect(plan.diff[0].after).toEqual(["notes     G4/q G4/q", "words v1  Day falls", "words v2  Night falls"]);
    expect(plan.diff[3]).toMatchObject({ before: [], after: ["fine"] });
    const text = planText(plan);
    expect(text).toContain("- words v2  Night comes");
    expect(text).toContain("+ words v2  Night falls");
    // The editor applies the plan's changeset to the current score.
    expect(soprano(applyChangeset(hymn(), plan.changeset).score)[2].pitches[0].step).toBe("A");
  });

  test("refuse another song or revision", () => {
    expect(() =>
      buildPlan(hymn(), { id: "hymn", revision: 4 }, changeset([{ why: "x", bars: 1, form: { segno: true } }]), ""),
    ).toThrow(/revision 3, but the song is at revision 4/);
    expect(() =>
      buildPlan(hymn(), { id: "other", revision: 3 }, changeset([{ why: "x", bars: 1, form: { segno: true } }]), ""),
    ).toThrow(/not other/);
  });

  test("compare marks changed tokens", () => {
    const { left, right } = compare(["a", "b", "c"], ["a", "x", "c"]);
    expect(left.filter((m) => m.changed).map((m) => m.text)).toEqual(["b"]);
    expect(right.filter((m) => m.changed).map((m) => m.text)).toEqual(["x"]);
  });
});
