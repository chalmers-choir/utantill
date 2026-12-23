import { expect, test } from "bun:test";
import { meiId, midiOf, playOrder, SCHEMA_VERSION, toMei, TPQ, unroll, type Score } from "@utantill/core/score";
import { scoringTrack } from "@utantill/core/take";

// The sheet view reads the written score, while playback, practice and scoring
// read the unrolled one. These checks tie both back to the same written notes.
const bar = 4 * TPQ;
const pitch = (step: "C" | "E" | "G", octave = 4) => ({ step, alter: 0, octave });
// |: 1 [1. 2 :|] [2. 3] 4 (D.C. al Fine, Fine in 3) with a tie, two verses and a divisi voice.
const score: Score = {
  schemaVersion: SCHEMA_VERSION,
  title: "Form",
  composer: "",
  bpm: 90,
  throughs: 1,
  tempos: [
    { m: 0, offset: 0, bpm: 90 },
    { m: 3, offset: 0, bpm: 60, ramp: TPQ },
  ],
  measures: [
    {
      id: "m1",
      label: "1",
      length: bar,
      time: { beats: 4, unit: 4 },
      key: { fifths: 0, mode: "major" },
      repeatStart: true,
    },
    { id: "m2", label: "2a", length: bar, ending: [1], repeatEnd: 2 },
    { id: "m3", label: "2b", length: bar, ending: [2], fine: true },
    { id: "m4", label: "3", length: bar, jump: { to: "start", until: "fine" } },
  ],
  parts: [
    {
      id: "P",
      name: "Alto",
      role: "voice",
      clef: "treble",
      voices: [
        {
          id: "A",
          name: "Alto",
          notes: [
            {
              id: "a",
              m: 0,
              offset: 0,
              duration: bar,
              pitches: [pitch("C")],
              lyrics: { "1": { text: "one", syllabic: "single" }, "2": { text: "two", syllabic: "single" } },
            },
            { id: "b", m: 1, offset: 0, duration: bar, pitches: [pitch("E")] },
            { id: "c", m: 2, offset: 0, duration: bar, pitches: [pitch("G")], tie: true },
            { id: "d", m: 3, offset: 0, duration: bar, pitches: [pitch("G")] },
          ],
        },
        { id: "D", name: "Alto div.", notes: [{ id: "e", m: 1, offset: 0, duration: bar / 2, pitches: [pitch("G")] }] },
      ],
    },
  ],
};
const written = new Map(score.parts.flatMap((p) => p.voices.flatMap((v) => v.notes.map((n) => [n.id, n] as const))));
const played = unroll(score, { id: "form", revision: 1 });

test("played bars follow the play order with written lengths and labels", () => {
  const order = playOrder(score).map((p) => p.m);
  expect(order).toEqual([0, 1, 0, 2, 3, 0, 2]);
  expect(played.writtenBars).toEqual(order);
  expect(played.boundaries).toEqual(order.reduce((at, m) => [...at, at.at(-1)! + score.measures[m].length / TPQ], [0]));
});

test("every played note is a written note at its written place and pitch", () => {
  const heard = new Set<string>();
  for (const note of played.tracks.flat()) {
    const source = written.get(note.ref.note)!;
    heard.add(source.id);
    expect(note.midi).toBe(midiOf(source.pitches[0]));
    expect(played.writtenBars![note.bar]).toBe(source.m);
    expect(note.start).toBe(played.boundaries[note.bar] + source.offset / TPQ);
  }
  // d continues c, so it sounds without an attack of its own.
  expect([...heard].sort()).toEqual(["a", "b", "c", "e"]);
});

test("the engraving holds every written note once, however often it is played", () => {
  const mei = toMei(score);
  for (const id of written.keys()) expect(mei.split(`xml:id="${meiId("n", id)}"`)).toHaveLength(2);
});

test("a singer is scored on the notes that are played", () => {
  const targets = scoringTrack(played, 0);
  for (const target of targets) {
    const sounding = played.tracks
      .flat()
      .filter((n) => n.start <= target.start && n.start + n.duration >= target.start + target.duration)
      .map((n) => n.midi);
    expect([target.midi, ...(target.extra ?? []).map((p) => p.midi)].sort()).toEqual(sounding.sort());
  }
  const total = (track: { duration: number }[]) => track.reduce((sum, n) => sum + n.duration, 0);
  expect(total(targets)).toBe(total(played.tracks[0]));
});
