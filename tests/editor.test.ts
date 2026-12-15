import test from "node:test";
import assert from "node:assert/strict";
import { demo, type Song } from "@utantill/core/music";
import { tempoClock } from "@utantill/core/tempo";
import { passages } from "@utantill/core/take";
import { alignLyrics, scoreProblem } from "@utantill/core/edit";
import { writtenPitch, notation } from "@utantill/core/keySignature";
import { tempoList } from "@utantill/core/report";
import { Practice } from "../apps/web/src/features/practice/engine";
import { readScore } from "../apps/api/src/features/library/importer";

const score: Song = {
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
  const clock = tempoClock(score);
  assert.equal(clock.bpm(3), 90);
  assert.equal(clock.bpm(5.8), 60);
  assert.equal(clock.bpm(8), 120);
  assert.equal(clock.bpm(10), 120);
  assert.ok(Math.abs(clock.time(5) - (0.5 + 4 * Math.log(2))) < 1e-10);
  const slow = tempoClock(score, 60);
  for (let b = 0; b < 16; b += 0.125) {
    assert.ok(Math.abs(clock.beat(clock.time(b)) - b) < 1e-9);
    assert.ok(Math.abs(slow.time(b) - clock.time(b) * 2) < 1e-9);
  }
});
test("a seek into a ramp gives the same note times in playback and saved review", () => {
  const e = new Practice(() => {});
  e.load(score);
  e.bpm = 100;
  e.seek(2.5);
  e.scheduled = e.startBeat;
  e.context = { currentTime: 10 } as AudioContext;
  const attacks: number[] = [];
  e.tone = (channel, _, time) => {
    if (channel === 0) attacks.push(time);
  };
  e.schedule();
  const sequence = passages({
    score: { ...score, track: e.track, timing: { bpm: score.bpm, tempos: score.tempos } },
    recorded: true,
    segments: [{ at: 0, beat: e.startBeat, bpm: e.bpm, duration: 10 }],
    frames: [],
  });
  assert.ok(sequence.length > 8);
  assert.deepEqual(
    sequence.map((p) => p.at),
    attacks.slice(0, sequence.length),
  );
});
test("score edits validate timing, spelling, voice assignments and non-overlapping tempos", () => {
  const song = structuredClone(score);
  assert.equal(scoreProblem(song), "");
  song.tracks[0][0].duration = 2;
  assert.match(scoreProblem(song), /overlap/);
  song.tracks[0][0].duration = 1;
  song.tracks[0][0].name = "D3";
  assert.match(scoreProblem(song), /pitch/);
  song.voices = ["Alto"];
  assert.match(scoreProblem(song), /voice/);
  assert.equal(
    tempoList.safeParse([
      { start: 0, end: 4, bpm: 65 },
      { start: 2, end: 2, bpm: 70 },
    ]).success,
    false,
  );
});
test("explicit enharmonic spelling survives key changes and cancels within the octave", () => {
  const n = { ...demo.tracks[0][0], ...writtenPitch(30, 1), explicit: true };
  const staff = notation(demo.key).staff([n, n, { ...n, ...writtenPitch(30, 0) }]);
  assert.equal(staff[0].name, "E♯4");
  assert.deepEqual(
    staff.map((n) => n.accidental),
    ["♯", "", "♮"],
  );
});
test("lyric repair keeps existing text and respects independent rhythms", () => {
  const [a, b, c] = demo.tracks[0];
  const line = [
    { ...a, word: "mine" },
    { ...b, word: "" },
    { ...c, start: 2.5, word: "" },
  ];
  assert.deepEqual(
    alignLyrics(line, [a, b, c]).map((n) => n.word),
    ["mine", b.word, ""],
  );
  assert.equal(line[1].word, "");
});
test("explicit MusicXML tempo events follow repeats and stay attached to beat positions", () => {
  const xml =
    '<score-partwise><part><measure><sound tempo="110"/><note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration></note><direction><sound tempo="85"/></direction><note><rest/><duration>2</duration></note><barline><repeat direction="backward"/></barline></measure></part></score-partwise>';
  const song = readScore("solo.xml", new TextEncoder().encode(xml));
  assert.equal(song.bpm, 110);
  assert.deepEqual(
    song.tempos?.map((m) => [m.start, m.bpm]),
    [
      [2, 85],
      [4, 110],
      [6, 85],
    ],
  );
});

import { layoutScore } from "../apps/web/src/features/practice/engraving";
import { underlay } from "@utantill/core/edit";
test("lyric paste treats word breaks, melismas and syllables independently", () => {
  assert.deepEqual(underlay("Hö-ga   _\nber- gen"), ["Hö-", "ga", "_", "ber-", "gen"]);
});
test("tied fragments cross barlines with one lyric and one scoring target", () => {
  const note = { ...demo.tracks[0][0], start: 3, duration: 3.5 };
  const layout = layoutScore({ ...demo, tracks: [[note]] }, 80);
  assert.deepEqual(
    layout.notes[0].map((n) => [n.start, n.duration, n.tie, n.word, n.index]),
    [
      [3, 1, true, note.word, 0],
      [4, 2, true, "", 0],
      [6, 0.5, false, "", 0],
    ],
  );
});
