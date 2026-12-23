import test from "node:test";
import assert from "node:assert/strict";
import { Practice } from "../../apps/web/src/features/practice/audio/engine";
import { accuracy, empty, bias, deviation, tally, passages, pitchRoll, matchSplit } from "@utantill/core/take";
import { fromLegacy, ticks, unroll } from "@utantill/core/score";
import { demo, notes, pitch, currentNote, beats, frequency, midiFor, noteName } from "@utantill/core/music";

test("four voices share the same complete 16-bar timeline", () => {
  let t = 0;
  for (const [i, n] of notes.entries()) {
    assert.equal(n.start, t);
    assert.equal(currentNote(t), i);
    assert.equal(n.voices.length, 4);
    n.voices.forEach((p) => {
      assert.equal(noteName(p.midi), p.name);
      assert.equal(Math.round(midiFor(frequency(p.midi))), p.midi);
    });
    t += n.duration;
  }
  assert.equal(t, beats);
  assert.equal(currentNote(t), -1);
});
test("cents on either side of target", () => {
  const result = empty();
  assert.equal(accuracy(result), null);
  for (const cents of [-51, -50, 0, 50, 51]) tally(result, cents);
  assert.equal(accuracy(result), 60);
  assert.equal(bias(result), 0);
  assert.equal(deviation(result), 40);
});
test("run the pitch detector with simulated input in each voice range", () => {
  for (let part = 0; part < 4; part++) {
    const e = new Practice(() => {});
    e.select(part);
    e.running = true;
    e.bpm = 60;
    e.offset = 0;
    let hz = frequency(notes[0].voices[part].midi);
    const ctx = { currentTime: 0.2, sampleRate: 48000 };
    e.context = ctx as AudioContext;
    e.analyser = {
      getFloatTimeDomainData(buf: Float32Array) {
        for (let i = 0; i < buf.length; i++) buf[i] = 0.18 * Math.sin((i * 2 * Math.PI * hz) / ctx.sampleRate);
      },
    } as AnalyserNode;
    e.tick();
    assert.equal(e.score, 100);
    hz *= 2 ** (1 / 12);
    ctx.currentTime += 0.1;
    e.tick();
    assert.equal(e.score, 50);
    hz = 0;
    ctx.currentTime += 0.1;
    e.tick();
    assert.equal(e.score, 50);
    assert.equal(e.midi, null);
  }
});
test("loop range and restart", () => {
  const e = new Practice(() => {});
  e.loop = true;
  e.from = 3;
  e.to = 5;
  e.seek(28);
  assert.equal(e.position, 20);
  e.restart();
  assert.equal(e.position, 8);
});

import { chirp, estimate } from "../../apps/web/src/features/practice/calibration/calibration";
import { Recording } from "../../apps/web/src/shared/audio/capture";

test("find round-trip lag in three quiet inverted echoes and reject noise or inconsistent timing", () => {
  const rate = 48000,
    starts = [0, rate, rate * 2],
    signal = new Float32Array(rate * 3);
  const pilot = chirp(rate);
  assert.throws(() => estimate(signal, rate, starts));
  for (const at of starts)
    signal.set(
      pilot.map((x) => -x * 0.05),
      at + rate * 0.183,
    );
  for (let i = 0; i < signal.length; i++) signal[i] += 0.0001 * Math.sin(i * 0.11);
  assert.equal(estimate(signal, rate, starts), 183);
  signal.set(pilot, rate * 0.031);
  assert.throws(() => estimate(signal, rate, starts));
});
test("audio is trimmed at the count-in, aligned after a pause and padded during gaps", () => {
  const r = new Recording();
  r.sections = [
    {
      origin: 4,
      at: 0,
      blocks: [{ start: 2, data: Float32Array.from([1, 1, 0.5, 0]) }],
    },
    {
      origin: 30,
      at: 4,
      blocks: [{ start: 30, data: Float32Array.from([-1, 0.5, 1]) }],
    },
  ];
  assert.deepEqual(Array.from(r.render(6, 1)!.samples), [16384, 0, 0, 0, -32767, 16384]);
});
test("repeated notes are distinct in review after a seek and tempo change", () => {
  const data = passages({
    segments: [
      { at: 0, beat: 0, bpm: 60, duration: 1 },
      { at: 1, beat: 0, bpm: 120, duration: 0.5 },
    ],
    frames: [
      [0.3, -20],
      [1.3, 35],
    ],
    recorded: false,
  });
  assert.deepEqual(
    data.map((p) => [p.index, bias(p.score), accuracy(p.score)]),
    [
      [0, -20, 80],
      [0, 35, 65],
    ],
  );
});

test("a held pitch stays level over changing targets and octave errors remain visible", () => {
  const take = {
    segments: [{ at: 0, beat: 0, bpm: 60, duration: 4 }],
    frames: [
      [0.4, 23],
      [2.2, -77],
      [3.4, -1200],
    ] as [number, number][],
    recorded: false,
  };
  const roll = pitchRoll(passages(take), take.frames, 0);
  assert.deepEqual(
    roll.targets.map((n) => n.midi),
    [64, 64, 65, 67],
  );
  assert.deepEqual(
    roll.trace.map((p) => p.midi),
    [64.23, 64.23, 55],
  );
  assert.ok(roll.bottom < 55 && roll.top > 67);
});
test("pitch roll uses the selected part and correct visit after a seek", () => {
  const take = {
    segments: [
      { at: 0, beat: 0, bpm: 60, duration: 1 },
      { at: 1, beat: 3, bpm: 120, duration: 0.5 },
    ],
    frames: [
      [0.2, 0],
      [1, 25],
    ] as [number, number][],
    recorded: false,
  };
  const roll = pitchRoll(passages(take), take.frames, 1);
  assert.deepEqual(
    roll.trace.map((p) => p.midi),
    [60, 64.25],
  );
  assert.equal(pitchRoll(passages(take), [], 1).trace.length, 0);
});

import {
  recommend,
  singingDelays,
  beatSeconds,
  countInBeats,
} from "../../apps/web/src/features/practice/calibration/singingTest";
test("singing test measures four onsets and ignores background and click bleed", () => {
  for (const rate of [44100, 48000]) {
    const first = Math.round(rate * countInBeats * beatSeconds);
    assert.equal(first, rate * 3.2);
    const samples = Float32Array.from(
      { length: Math.ceil(rate * 8.5 * beatSeconds) },
      (_, i) => 0.0005 * Math.sin(i * 0.424),
    );
    const offsets = [180, 195, 170, 185];
    offsets.forEach((delay, i) => {
      const at = first + Math.round(rate * i * beatSeconds);
      for (let k = 0; k < rate * 0.03; k++) samples[at + k] += 0.012 * Math.sin((2 * Math.PI * 1320 * k) / rate);
      for (let k = 0; k < rate * 0.21; k++)
        samples[at + Math.round((rate * delay) / 1000) + k] +=
          0.08 * Math.sin((2 * Math.PI * 185 * k) / rate) * Math.min(1, k / (rate * 0.016));
    });
    const delays = singingDelays(samples, rate, first);
    delays.forEach((d, i) => assert.ok(d !== null && Math.abs(offsets[i] - d) <= 5));
    const result = recommend(delays);
    assert.equal(result.heard, 4);
    assert.ok(Math.abs(result.ms - 183) <= 5);
  }
});
test("singing test tolerates a missed beat but rejects silence and erratic timing", () => {
  assert.equal(recommend([160, null, 155, 165]).ms, 160);
  assert.equal(recommend([160, 505, 155, 165]).ms, 160);
  assert.throws(() => recommend([60, 205, 390, 130]));
  assert.throws(() => recommend(singingDelays(new Float32Array(48000 * 7), 48000, 48000 * 3)));
});

import { cleanSession, PitchFilter } from "@utantill/core/pitchFilter";
import type { Frame, Take } from "@utantill/core/take";

test("live pitch ignores isolated octave slips in either direction but keeps sustained ones", () => {
  const e = new Practice(() => {});
  e.running = true;
  e.bpm = 60;
  e.offset = 0;
  const ctx = { currentTime: 0.2, sampleRate: 48000 };
  e.context = ctx as AudioContext;
  const target = notes[0].voices[0].midi;
  let hz = 0;
  e.analyser = {
    getFloatTimeDomainData(buf: Float32Array) {
      for (let i = 0; i < buf.length; i++) buf[i] = 0.18 * Math.sin((i * 2 * Math.PI * hz) / ctx.sampleRate);
    },
  } as AnalyserNode;
  function sing(semitones: number) {
    hz = frequency(target + semitones);
    ctx.currentTime += 0.035;
    e.tick();
  }
  for (const semitones of [0, -12, 0, 12, 0]) {
    sing(semitones);
    assert.equal(e.score, 100);
    assert.ok(e.cents === 0);
  }
  assert.equal(e.take.frames.length, 3);
  sing(-12);
  sing(-12);
  assert.equal(e.take.frames.length, 5);
  assert.equal(e.score, 60);
  assert.equal(e.cents, -1200);
});
test("preserve octave readings across notes, gaps, and at the end of a take", () => {
  const frames: Frame[] = [];
  const filter = new PitchFilter((_, frame) => frames.push(frame));
  filter.push(1, [0.1, 5]);
  filter.push(1, [0.14, -1200]);
  filter.push(2, [0.18, 0]);
  filter.push(2, [0.22, 1200]);
  filter.push(2, [0.5, 0]);
  filter.push(2, [0.54, -1200]);
  filter.flush();
  assert.deepEqual(
    frames.map((f) => f[1]),
    [5, -1200, 0, 1200, 0, -1200],
  );
});
test("review cleans old octave glitches without rewriting the take or smoothing its score", () => {
  const take: Take = {
    segments: [{ at: 0, beat: 0, bpm: 60, duration: 1 }],
    frames: [
      [0.1, 0],
      [0.135, 30],
      [0.17, 0],
      [0.205, -1180],
      [0.24, 0],
    ],
    recorded: false,
  };
  const cleaned = cleanSession({ take, accuracy: 74 });
  assert.equal(take.frames.length, 5);
  assert.equal(cleaned.take.frames.length, 4);
  assert.equal(cleaned.accuracy, 93);
  const roll = pitchRoll(passages(cleaned.take), cleaned.take.frames, 0);
  assert.equal(roll.trace[1].cents, 20);
  assert.equal(cleaned.take.frames[1][1], 30);
  assert.ok(roll.bottom > 55);
});
test("count-in cues the selected opening or loop note once, with the last two beats free", () => {
  for (const part of [0, 1, 2, 3])
    for (const first of [0, 8]) {
      const e = new Practice(() => {});
      e.context = { currentTime: 0 } as AudioContext;
      e.part = part;
      e.bpm = 60;
      e.origin = 4;
      e.startBeat = first;
      e.scheduled = first - 4;
      e.levels[part] = 0;
      const calls: number[][] = [];
      e.tone = (...args) => {
        calls.push(args);
      };
      for (let t = 0; t < 4; t++) {
        e.context = { currentTime: t } as AudioContext;
        e.schedule();
      }
      assert.deepEqual(
        calls.filter((c) => c[0] === 5),
        [[5, frequency(notes[currentNote(first)].voices[part].midi), 0, 2]],
      );
      assert.equal(calls.filter((c) => c[0] === 4).length, 4);
      assert.equal(calls.length, 5);
    }
});

test("count-in follows the written meter at the song or loop start, including pickups", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { setInterval: () => 0 },
  });
  try {
    for (const [beats, denominator, loop, pickup = 0.5] of [
      [4, 4, false, 1],
      [4, 4, false],
      [4, 4, false, 4],
      [3, 4, false],
      [2, 2, false],
      [6, 8, true],
      [5, 8, true],
      [1, 4, true],
    ] as const) {
      const e = new Practice(() => {});
      const unit = 4 / denominator;
      const length = beats * unit;
      e.song = {
        ...e.song,
        meter: loop ? [4, 4] : [beats, denominator],
        meters: loop
          ? [
              [4, 4],
              [beats, denominator],
            ]
          : undefined,
        boundaries: [0, pickup, pickup + length],
      };
      e.loop = loop;
      e.from = e.to = 2;
      e.seek(e.first);
      e.bpm = 60;
      const clock = {
        currentTime: 0,
        state: "running",
        createGain: () => ({ connect() {}, gain: { setTargetAtTime() {} } }),
      };
      e.context = clock as unknown as AudioContext;
      const clicks: number[][] = [];
      const cues: number[] = [];
      e.tone = (channel, hz, time, duration) => {
        if (channel === 4) clicks.push([hz, time]);
        if (channel === 5) cues.push(duration);
      };
      e.toggle();
      const lead = loop || pickup === length ? length : length - pickup;
      const clicksExpected = Math.ceil(lead / unit);
      assert.equal(e.origin, 0.025 + lead);
      assert.equal(e.count, clicksExpected);
      for (let i = 0; i < clicksExpected; i++) {
        clock.currentTime = 0.025 + (i + 0.1) * unit;
        e.tick();
        e.schedule();
        assert.equal(e.count, clicksExpected - i);
        assert.equal(clicks[i][0], i === 0 ? 1450 : 950);
        assert.ok(Math.abs(clicks[i][1] - (0.025 + i * unit)) < 1e-7);
      }
      clock.currentTime = e.origin;
      e.tick();
      e.schedule();
      assert.equal(e.count, 0);
      assert.equal(clicks.length, clicksExpected);
      assert.equal(cues.length, 1);
      assert.ok(cues[0] < length);
    }
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("split notes score against the nearest pitch live and in saved reviews", () => {
  const e = new Practice(() => {});
  const song = structuredClone(e.song);
  const first = song.tracks[0][0];
  first.cents = 15;
  first.extra = [pitch("C4"), pitch("G4")];
  e.song = song;
  e.running = true;
  e.bpm = 60;
  e.offset = 0;
  const ctx = { currentTime: 0.2, sampleRate: 48000 };
  e.context = ctx as AudioContext;
  let midi = 60;
  e.analyser = {
    getFloatTimeDomainData(buf: Float32Array) {
      for (let i = 0; i < buf.length; i++)
        buf[i] = 0.18 * Math.sin((i * 2 * Math.PI * frequency(midi)) / ctx.sampleRate);
    },
  } as AnalyserNode;
  for (const value of [60, 64.15, 67]) {
    midi = value;
    ctx.currentTime += 0.1;
    e.tick();
    assert.equal(e.score, 100);
    assert.equal(e.targetName, noteName(value));
  }
  assert.deepEqual(
    e.take.frames.map((f) => f[1]),
    [-415, 0, 285],
  );
  const take: Take = {
    ...e.take,
    segments: [{ at: 0, duration: 1, beat: 0, bpm: 60 }],
    score: { ...song, track: e.track },
  };
  const review = cleanSession({ take, accuracy: 33 });
  assert.equal(review.accuracy, 100);
  const roll = pitchRoll(passages(review.take), review.take.frames, 0);
  assert.deepEqual(
    roll.trace.map((p) => Math.round(p.midi * 100)),
    [6000, 6415, 6700],
  );
  assert.equal(accuracy(roll.targets[0].score), 100);
  assert.equal(take.frames[0][1], -415);
});

test("independent divisi count only during their sounding beats and in their own part", () => {
  const score = fromLegacy(demo);
  const first = score.parts[0].voices[0].notes[0];
  score.parts[0].voices.push({
    id: "P1V2",
    name: "Soprano div. 2",
    notes: [
      { id: "d1", m: 0, offset: ticks(0.25), duration: ticks(0.5), pitches: [{ step: "G", alter: 0, octave: 4 }] },
    ],
  });
  score.parts.push({
    id: "Pno",
    name: "Piano",
    role: "accompaniment",
    clef: "treble",
    voices: [{ id: "PnoV1", name: "Piano", notes: [{ ...first, id: "a1", lyrics: undefined }] }],
  });
  const song = unroll(score, { id: "divisi", revision: 1 });
  const e = new Practice(() => {});
  e.load(song);
  assert.deepEqual(e.parts, ["Soprano", "Soprano div. 2", "Alto", "Tenor", "Bass"]);
  assert.deepEqual(
    e.track.slice(0, 3).map((n) => [n.start, n.duration, matchSplit(n, [0, 305])[1]]),
    [
      [0, 0.25, 305],
      [0.25, 0.5, 5],
      [0.75, 0.25, 305],
    ],
  );
  assert.equal(song.tracks[0][0].extra, undefined);
  e.select(1);
  assert.equal(e.track, song.tracks[1]);
  e.select(2);
  assert.equal(e.track, song.tracks[2]);

  // Accompaniment plays on its own channel after click and cue, and is never a line.
  const calls: number[] = [];
  e.context = { currentTime: 0 } as AudioContext;
  e.tone = (channel) => {
    calls.push(channel);
  };
  e.schedule();
  assert.deepEqual([...new Set(calls)].sort(), [0, 2, 3, 4, 7]);
});

test("input changes preserve the active mic on failure and release it on success", async () => {
  const old = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  const requests: MediaTrackConstraints[] = [];
  let stopped = 0;
  const track = {
    stop() {
      stopped++;
    },
  };
  const devices = {
    async getUserMedia({ audio }: { audio: MediaTrackConstraints }) {
      requests.push(audio);
      if (requests.length === 2) throw Error("Unavailable");
      return { getAudioTracks: () => [track], getTracks: () => [track] };
    },
  };
  Object.defineProperty(navigator, "mediaDevices", { value: devices, configurable: true });
  try {
    const e = new Practice(() => {});
    e.context = {
      state: "running",
      createAnalyser: () => ({}),
      createMediaStreamSource: () => ({ connect() {} }),
    } as unknown as AudioContext;
    assert.ok(await e.chooseInput("usb"));
    assert.equal(requests.length, 0);
    await e.mic();
    assert.deepEqual(requests[0].deviceId, { exact: "usb" });
    const original = e.stream;
    assert.ok(original);
    assert.equal(await e.chooseInput("missing"), false);
    assert.equal(e.inputId, "usb");
    assert.equal(e.stream, original);
    assert.equal(stopped, 0);
    assert.ok(await e.chooseInput(""));
    assert.equal(requests[2].deviceId, undefined);
    assert.equal(stopped, 1);
    e.armed = e.running = true;
    assert.equal(await e.chooseInput("usb"), false);
    assert.equal(requests.length, 3);
    e.armed = e.running = false;
    e.disconnect();
    assert.equal(stopped, 2);
  } finally {
    if (old) Object.defineProperty(navigator, "mediaDevices", old);
    else Reflect.deleteProperty(navigator, "mediaDevices");
  }
});

test("ending a recording saves once and returns Play to listening mode", () => {
  let saves = 0;
  const practice = new Practice(() => {
    saves++;
  });
  practice.context = { sampleRate: 44100 } as AudioContext;
  practice.armed = true;
  practice.seconds = 1;
  practice.recorder.sections = [{ origin: 0, at: 0, blocks: [{ start: 0, data: new Float32Array([0.1]) }] }];
  practice.toggle();
  assert.equal(practice.completed, true);
  assert.equal(practice.armed, false);
  assert.equal(practice.running, false);
  practice.finish();
  assert.equal(saves, 1);
});
