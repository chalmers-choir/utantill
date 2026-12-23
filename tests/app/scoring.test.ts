import test from "node:test";
import assert from "node:assert/strict";
import { since, scoringReport } from "../../apps/api/src/features/practice/scoring";
import { Practice, demoSong as demo } from "../../apps/web/src/features/practice/audio/engine";
import { findMixes, playMix } from "../../apps/web/src/features/scoring/mixes";
import { men } from "@utantill/core/music";
import { averageRoll, suggestions, totals } from "../../apps/web/src/features/scoring/pitchSummary";
import { accuracy, bias, deviation, type Take } from "@utantill/core/take";

function recording(cents: number[], part = "Soprano", song = demo.id) {
  const take: Take = {
    recorded: true,
    segments: [{ beat: 0, bpm: 60, at: 0, duration: cents.length }],
    score: {
      id: song,
      title: demo.title,
      revision: 1,
      track: demo.tracks[part === "Alto" ? 1 : 0],
      boundaries: demo.boundaries,
    },
    frames: cents.flatMap((c, i) => [0.1, 0.14, 0.18, 0.22].map((t) => [i + t, c] as [number, number])),
  };
  return { part, take, id: 1, played: new Date().toISOString(), seconds: cents.length, accuracy: null };
}

test("time filters use elapsed hours across midnight and daylight saving changes", () => {
  const now = Date.parse("2026-03-09T02:15:00Z");
  assert.equal(since("all", now), undefined);
  assert.equal(since("7d", now), "2026-03-02T02:15:00.000Z");
  assert.equal(since("24h", now), "2026-03-08T02:15:00.000Z");
});
test("listening and mic-only practice do not save, a captured clip does", () => {
  let saved = 0;
  const e = new Practice(({ take }, clip) => {
    assert.ok(clip);
    assert.ok(take.recorded);
    saved++;
  });
  e.context = { sampleRate: 44100 } as AudioContext;
  e.seconds = 1;
  e.finish();
  e.seconds = 1;
  e.take.frames = [[0.1, 2]];
  e.finish();
  assert.equal(saved, 0);
  e.seconds = 1;
  e.recorder.sections = [{ origin: 0, at: 0, blocks: [{ start: 0, data: new Float32Array([0.5]) }] }];
  assert.ok(e.canSave);
  e.finish();
  e.finish();
  assert.equal(saved, 1);
});
test("old listens are excluded, unpitched recordings remain available and silent frames carry no weight", () => {
  const { result, add } = scoringReport();
  const listen = recording([45]);
  listen.take.recorded = false;
  add(listen);
  add({ ...listen, take: null });
  const quiet = recording([0]);
  quiet.take.frames = [];
  add(quiet);
  add(recording([20, -40, 10]));
  assert.equal(result.recordings.length, 2);
  assert.equal(result.recordings[0].accuracy, null);
  const t = totals(result.groups);
  assert.equal(t.heard, 12);
  assert.equal(bias(t), -3);
  assert.equal(accuracy(t), 77);
  assert.equal(deviation(t), 23);
  assert.equal(t.flat, 4);
  assert.equal(t.sharp, 4);
});
test("combine the same note across takes, separating parts and songs and preserving opposing misses", () => {
  const { result, add } = scoringReport();
  add(recording([30, 25, 0, 4, -40]));
  add(recording([-30, 25, 0, 4, -40]));
  add(recording([30], "Alto"));
  add(recording([-20], "Soprano", "another"));
  assert.equal(result.groups.length, 3);
  const group = result.groups[0];
  const picks = suggestions([group]);
  assert.equal(picks.length, 2);
  assert.equal(picks[0].direction, "flat");
  assert.equal(picks[0].bar, 1);
  assert.equal(picks[1].direction, "variable");
  assert.equal(picks[1].offset, 7);
  assert.equal(picks[1].distance, 15);
  assert.equal(averageRoll(group).targets[0].midi, 64);
  assert.equal(suggestions([result.groups[1]])[0].direction, "sharp");
});
test("tempo changes, jumps and repeats map to the original note and count as one take", () => {
  const { result, add } = scoringReport();
  const r = recording([40, 40, 40]);
  r.take.segments = [
    { at: 0, beat: 4, bpm: 120, duration: 1 },
    { at: 1, beat: 4, bpm: 60, duration: 2 },
  ];
  add(r);
  const group = result.groups[0];
  assert.equal(group.notes[0].score.heard, 0);
  assert.equal(group.notes[4].attempts, 1);
  assert.equal(group.notes[4].score.heard, 8);
  assert.equal(group.notes[5].score.heard, 4);
  assert.equal(suggestions([group]).length, 1);
});
test("recurring misses rank above a one-off and very short observations are skipped", () => {
  const { result, add } = scoringReport();
  for (let i = 0; i < 45; i++) add(recording([25, 0, 0, 0, i ? 0 : 85]));
  const r = recording([0]);
  r.take.segments[0].beat = 8;
  r.take.frames = [[0.2, 85]];
  add(r);
  const picks = suggestions(result.groups);
  assert.equal(result.recordings.length, 46);
  assert.equal(picks.length, 1);
  assert.equal(picks[0].bar, 0);
});

test("mix timing accepts a pause but excludes seeks and tempo changes", () => {
  const { add, result } = scoringReport();
  for (const [beat, bpm] of [
    [5, 120],
    [4, 120],
    [5, 90],
  ]) {
    const row = recording([0, 0]);
    row.take.segments = [
      { at: 0, beat: 3, bpm: 120, duration: 1 },
      { at: 1, beat, bpm, duration: 1 },
    ];
    add(row);
  }
  assert.deepEqual(
    result.recordings.map((row) => row.mix),
    [{ revision: 1, bpm: 120, beat: 3, duration: 2 }, null, null],
  );
});

test("mixes prioritize each part's best local score over recency and length", () => {
  const { add, result } = scoringReport();
  for (const [id, part, cents] of [
    [9, "Soprano", 0],
    [8, "Soprano", 20],
    [7, "Alto", 15],
    [6, "Tenor", null],
    [5, "Bass", null],
    [4, "Soprano", 5],
    [3, "Alto", 30],
    [2, "Tenor", 100],
  ] as const) {
    const row = recording(Array(id === 4 ? 1 : 4).fill(cents ?? 0), part);
    if (cents === null) row.take.frames = [];
    add({ ...row, id });
  }
  const [mix] = findMixes(result.recordings, new Set([8, 7, 6, 5, 4, 3, 2]));
  assert.deepEqual(
    mix.tracks.map((t) => t.id),
    [4, 7, 2, 5],
  );
  assert.deepEqual(
    mix.tracks.map((t) => t.accuracy),
    [95, 85, 0, null],
  );
  assert.equal(mix.duration, 1);
});

test("equal scores favor the longest shared passage, then the newest local take", () => {
  const { add, result } = scoringReport();
  for (const [id, part, length] of [
    [9, "Soprano", 1],
    [8, "Soprano", 4],
    [7, "Soprano", 3],
    [6, "Soprano", 4],
    [5, "Alto", 3],
    [4, "Tenor", 4],
    [3, "Bass", 4],
  ] as const)
    add({ ...recording(Array(length).fill(0), part), id });
  const ids = new Set([9, 7, 6, 5, 4, 3]);
  const rows = result.recordings;
  const [mix] = findMixes(rows, ids);
  assert.equal(mix.duration, 3);
  assert.deepEqual(
    mix.tracks.map((t) => t.id),
    [7, 5, 4, 3],
  );
  assert.deepEqual(findMixes(rows, ids, "another song"), []);
  ids.delete(3);
  assert.deepEqual(findMixes(rows, ids), []);
});

test("TTBB mixes require the same song, revision, start and tempo", () => {
  const { add, result } = scoringReport();
  men.forEach((part, id) => add({ ...recording([0], part), id }));
  const ids = new Set([0, 1, 2, 3]);
  const [first, ...rest] = result.recordings;
  assert.equal(findMixes(result.recordings, ids).length, 1);
  for (const change of [{ revision: 2 }, { beat: 1 }, { bpm: 61 }]) {
    const mix = { ...first.mix!, ...change };
    assert.deepEqual(findMixes([{ ...first, mix }, ...rest], ids), []);
  }
  assert.deepEqual(findMixes([{ ...first, song: "different" }, ...rest], ids), []);
});

test("seeking schedules every voice on one clock and stops them together", () => {
  const starts: number[][] = [];
  let stops = 0;
  const gain = { gain: { value: 0 }, connect() {}, disconnect() {} };
  const ctx = {
    currentTime: 10,
    createGain: () => gain,
    createBufferSource: () => ({
      connect() {},
      start(...args: number[]) {
        starts.push(args);
      },
      stop() {
        stops++;
      },
    }),
  } as unknown as AudioContext;
  const playback = playMix(ctx, Array(4).fill({}), 2, 7);
  assert.deepEqual(starts, Array(4).fill([10.04, 2, 5]));
  assert.equal(gain.gain.value, 0.25);
  playback.stop();
  assert.equal(stops, 4);
});

test("an inserted attack does not detach later notes from earlier takes", () => {
  const { add, result } = scoringReport();
  const latest = recording([0, 0]);
  latest.take.score!.track = [
    { ...demo.tracks[0][0], duration: 0.5 },
    { ...demo.tracks[0][0], start: 0.5, duration: 0.5 },
    ...demo.tracks[0].slice(1),
  ];
  add(latest);
  add(recording([0, 0]));
  assert.equal(result.groups[0].notes[2].attempts, 2);
  assert.equal(result.groups[0].notes[0].attempts, 1);
});
