import test from "node:test";
import assert from "node:assert/strict";
import { demo, barAt } from "@utantill/core/music";
import { scoringTrack, passages, type Take } from "@utantill/core/take";
import type { Performance } from "@utantill/core/score";
import { recordingProblem } from "../../apps/api/src/features/practice/validation";
import { decodeFrames, encodeFrames } from "../../apps/api/src/features/practice/storage";
import { storedDelay, readSetting, writeSetting } from "../../apps/web/src/app/storage";
import { visits } from "../../apps/web/src/features/practice/session/history";

test("blocked or malformed preferences leave playback usable", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw Error("Storage blocked");
      },
    });
    assert.equal(readSetting("song"), null);
    assert.equal(writeSetting("song", "123"), false);
    assert.deepEqual(visits(), []);
    for (const value of ["{}", "null", "invalid", '[null,1,{"song":12}]']) {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: { getItem: () => value },
      });
      assert.deepEqual(visits(), []);
    }
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
  for (const value of ["", "-1", "NaN", "601", null]) assert.equal(storedDelay(value), 100);
  assert.equal(storedDelay("0"), 0);
  assert.equal(storedDelay("600"), 600);
});

test("a divisi entering mid-tie starts a scoring target in its own measure", () => {
  const held = { ...demo.tracks[0][0], duration: 6 };
  const song = {
    ...demo,
    tracks: [[held], [demo.tracks[1][4]]],
    lines: [
      { voice: "P1V1", part: "P1", name: "Soprano", divisi: false },
      { voice: "P1V2", part: "P1", name: "Soprano div. 2", divisi: true },
    ],
  } as unknown as Performance;
  assert.deepEqual(
    scoringTrack(song, 0).map((n) => [n.start, n.bar]),
    [
      [0, 0],
      [4, 1],
      [5, 1],
    ],
  );
  assert.equal(barAt(song, -1), 0);
  assert.equal(barAt(song, 4 - 1e-8), 1);
  assert.equal(barAt(song, 64), 15);
});

test("review handles seeks into held notes and validates the elapsed timeline", () => {
  const take: Take = {
    recorded: true,
    score: { ...demo, track: demo.tracks[0] },
    frames: [
      [0.2, 1],
      [0.7, 2],
    ],
    segments: [
      { at: 0, beat: 3.5, bpm: 60, duration: 0.5 },
      { at: 0.5, beat: 1, bpm: 120, duration: 0.5 },
    ],
  };
  assert.equal(recordingProblem(take), undefined);
  assert.deepEqual(
    passages(take).map((p) => [p.index, p.at, p.end, p.score.heard]),
    [
      [3, 0, 0.5, 1],
      [1, 0.5, 1, 1],
    ],
  );
  assert.ok(
    recordingProblem({
      ...take,
      frames: [
        [0.5, 0],
        [0.4, 0],
      ],
    }),
  );
  assert.ok(recordingProblem({ ...take, segments: [take.segments[1]] }));
  assert.ok(recordingProblem({ ...take, score: { ...take.score!, boundaries: [0, 4, 4] } }));
  assert.ok(recordingProblem({ ...take, score: { ...take.score!, track: [...demo.tracks[0]].reverse() } }));
});

test("stored pitch frames keep time, cents and split offsets", () => {
  const plain: [number, number][] = [
    [0.25, 5],
    [1.5, -1200],
  ];
  assert.deepEqual(decodeFrames(encodeFrames(plain)), plain);
  assert.equal(encodeFrames(plain).byteLength, 4 * 5);
  const split: Take["frames"] = [
    [0.25, 5],
    [0.5, -3, 200],
  ];
  assert.deepEqual(decodeFrames(encodeFrames(split)), split);
  assert.deepEqual(decodeFrames(encodeFrames([])), []);
  // A Buffer slice from the driver need not be aligned.
  const bytes = encodeFrames(plain);
  const unaligned = new Uint8Array(bytes.byteLength + 1).subarray(1);
  unaligned.set(bytes);
  assert.deepEqual(decodeFrames(unaligned), plain);
});
