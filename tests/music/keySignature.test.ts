import test from "node:test";
import assert from "node:assert/strict";
import { TPQ, activeKeys, blankScore, enterNote, letterPitch, setKey, unroll } from "@utantill/core/score";
import { demo, pitch, tuned } from "@utantill/core/music";
import { cMajor, keyAt, writtenStaff, keys, keyName, notation, signatureSteps } from "@utantill/core/keySignature";

test("major and minor signatures place accidentals on the correct clef", () => {
  assert.equal(new Set(keys.map(keyName)).size, 30);
  assert.equal(keyName({ mode: "major", fifths: -4 }), "A♭ major");
  assert.equal(keyName({ mode: "minor", fifths: 0 }), "A minor");
  assert.deepEqual(signatureSteps(-4, false), [4, 7, 3, 6]);
  assert.deepEqual(signatureSteps(-4, true), [2, 5, 1, 4]);
  assert.deepEqual(signatureSteps(3, false), [8, 5, 9]);
});
test("accidentals are local to a staff, octave and measure, including chord tones", () => {
  const b = { ...demo.tracks[0][0], ...pitch("B4") };
  const bb = { ...b, midi: 70, name: "B♭4" };
  const { staff } = notation({ mode: "major", fifths: -1 });
  assert.deepEqual(
    staff([bb, b, b, { ...b, ...pitch("B3") }, bb, b, { ...bb, bar: 1 }]).map((n) => n.accidental),
    ["", "♮", "", "♮", "♭", "♮", ""],
  );
  assert.equal(staff([bb])[0].accidental, "");
  assert.equal(staff([{ ...b, ...pitch("E4"), extra: [b] }])[0].extra[0].accidental, "♮");
  assert.deepEqual(
    notation(cMajor)
      .staff([bb, bb, b])
      .map((n) => n.accidental),
    ["♭", "", "♮"],
  );
});
test("respelling a note can cross octave boundaries without changing its tuning", () => {
  const n = { ...demo.tracks[0][0], ...pitch("F4"), name: "F♯4", midi: 66, cents: -14 };
  const spell = (fifths: number) => notation({ mode: "major", fifths }).spell;
  assert.equal(spell(-5)(n).name, "G♭4");
  assert.equal(spell(7)(pitch("C4")).name, "B♯3");
  assert.equal(spell(-7)(pitch("B3")).name, "C♭4");
  assert.equal(tuned(n), 65.86);
  assert.equal(n.name, "F♯4");
});

test("a later key changes spelling from that measure without changing earlier pitches", () => {
  let score = blankScore(3, { beats: 4, unit: 4 }, "SATB");
  for (const m of [0, 1, 2])
    score = enterNote(score, "P1V1", { m, offset: 0 }, TPQ, letterPitch("F", activeKeys(score)[m], 34));
  score = setKey(score, 1, { fifths: 1, mode: "major" });
  const song = unroll(score, { id: "k", revision: 1 });
  assert.deepEqual(keyAt(song, 0), cMajor);
  assert.equal(keyName(keyAt(song, 1)), "G major");
  const f = { ...song.tracks[0][0], explicit: true };
  const track = [f, { ...f, bar: 1 }, { ...f, bar: 1 }];
  assert.deepEqual(
    writtenStaff(song, track).map((s) => s.accidental),
    ["", "♮", ""],
  );
  assert.equal(track[1].midi, 65);
});
