import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";
import { importBundle } from "../../apps/api/src/features/library/import";
import { frequency, tuned } from "@utantill/core/music";
import { Practice } from "../../apps/web/src/features/practice/audio/engine";
import { passages, pitchRoll } from "@utantill/core/take";
import { unroll } from "@utantill/core/score";
async function inspectZip(zip: Uint8Array) {
  const { score, assets } = await importBundle(zip);
  return unroll(score, { id: "test", revision: 1, assets });
}
const archive = readFileSync("apps/web/public/example-choir.zip");
const files = unzipSync(archive);
const score = files["Evening Bells.musicxml"];
test("ZIP imports independent tracks without MIDI, also from MXL", async () => {
  const mxl = zipSync({
    "META-INF/container.xml": strToU8(
      '<container><rootfiles><rootfile full-path="music.xml"/></rootfiles></container>',
    ),
    "music.xml": score,
  });
  for (const contents of [{ "a.xml": score }, { "a.mxl": mxl }] as Record<
    string,
    Uint8Array
  >[]) {
    const song = await inspectZip(zipSync(contents));
    assert.equal(song.title, "Evening Bells");
    assert.deepEqual(song.meter, [3, 4]);
    assert.deepEqual(song.boundaries, [0, 3, 6, 9, 12]);
    assert.equal(song.tracks[0][0].duration, 1);
    assert.equal(song.tracks[1][0].duration, 2);
  }
  await assert.rejects(
    inspectZip(zipSync({ "test.mid": files["Evening Bells.mid"] })),
    /exactly one/,
  );
});
test("MIDI matching checks pitches and beat positions and detects wrong tempo", async () => {
  assert.equal((await inspectZip(archive)).assets[1].status, "matched");
  for (const xml of [
    strFromU8(score).replaceAll("<step>E</step>", "<step>F</step>"),
    strFromU8(score).replaceAll('tempo="90"', 'tempo="110"'),
  ]) {
    const song = await inspectZip(
      zipSync({ ...files, "Evening Bells.musicxml": strToU8(xml) }),
    );
    assert.equal(song.assets[1].status, "mismatch");
  }
});
test("two-staff tenor and bass scores expand repeat with alternate ending, pickup and rests", async () => {
  const measure = (step: string, mark = "", dur = 4) =>
    `<measure><attributes><divisions>1</divisions></attributes><note><pitch><step>${step}</step><octave>3</octave></pitch><duration>${dur}</duration><voice>1</voice></note><backup><duration>${dur}</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>${dur}</duration><voice>2</voice></note>${mark}</measure>`;
  const bars =
    measure("C", "", 1) +
    measure("D") +
    measure(
      "E",
      '<barline><ending number="1" type="start"/><repeat direction="backward"/></barline>',
    ) +
    measure("F");
  const xml = `<score-partwise><part-list><score-part id="1"><part-name>Tenor</part-name></score-part><score-part id="2"><part-name>Bass</part-name></score-part></part-list><part id="1">${bars}</part><part id="2">${bars}</part></score-partwise>`;
  const song = await inspectZip(zipSync({ "test.xml": strToU8(xml) }));
  assert.deepEqual(song.boundaries, [0, 1, 5, 9, 10, 14, 18]);
  assert.deepEqual(
    song.tracks[0].map((n) => n.name),
    ["C3", "D3", "E3", "C3", "D3", "F3"],
  );
});
test("a tuned third changes the cue, backing, scoring, and saved piano roll", async () => {
  const song = await inspectZip(archive);
  const e = new Practice(() => {});
  song.tracks[0][0].cents = -14;
  e.load(song);
  const hz = frequency(64 - 0.14);
  const calls: number[][] = [];
  e.context = { currentTime: 0, sampleRate: 48000 } as AudioContext;
  e.tone = (...a) => calls.push(a);
  e.scheduled = -4;
  e.schedule();
  assert.deepEqual(
    calls.filter((a) => a[0] === 5 || a[0] === 0).map((a) => a[1]),
    [hz, hz],
  );
  e.context = { currentTime: 0.32, sampleRate: 48000 } as AudioContext;
  e.analyser = {
    getFloatTimeDomainData(buf: Float32Array) {
      for (let i = 0; i < buf.length; i++)
        buf[i] = 0.18 * Math.sin((i * 2 * Math.PI * hz) / 48000);
    },
  } as AnalyserNode;
  e.running = true;
  e.tick();
  assert.equal(e.score, 100);
  const take = {
    ...e.take,
    segments: [{ beat: 0, bpm: 90, at: 0, duration: 0.8 }],
    score: {
      track: e.track,
      boundaries: song.boundaries,
      title: song.title,
      id: song.id,
      revision: song.revision,
    },
  };
  const roll = pitchRoll(passages(take), take.frames, 0);
  assert.equal(roll.trace[0].midi, tuned(e.track[0]));
  assert.equal(roll.targets[0].midi, 63.86);
  assert.equal(roll.targets[1].midi, 67);
});
