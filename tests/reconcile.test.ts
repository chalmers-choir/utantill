import test from "node:test";
import assert from "node:assert/strict";
import { strToU8 } from "fflate";
import { readScore } from "../apps/api/src/features/library/importer";
import { applyChangeset, buildPlan, ChangesetError, planSchema } from "@utantill/core/changeset";
import { demo, type Song } from "@utantill/core/music";
import { barTokens, dumpSong, formatDuration, parseDuration, parsePitch } from "@utantill/core/notation";
import { barContext, linkRepeats, passes, versePeriod } from "@utantill/core/passes";
import { compare, planText } from "../apps/cli/src/report";

type Syllable = [number | string, string];
const note = (step: string, voice: number, lyrics: Syllable[] = [], duration = 1) =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration><voice>${voice}</voice>${lyrics
    .map(([n, t]) => `<lyric number="${n}"><syllabic>single</syllabic><text>${t}</text></lyric>`)
    .join("")}</note>`;
const backup = (d: number) => `<backup><duration>${d}</duration></backup>`;
const time = `<attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>`;
// One staff with two voices, as Sibelius exports a closed tenor score.
function closed(measures: string[], parts = 2) {
  const body = measures.map((m, i) => `<measure number="${i + 1}">${i ? "" : time}${m}</measure>`).join("");
  const other = measures
    .map((_, i) => `<measure number="${i + 1}">${i ? "" : time}${note("C", 1, [], 2)}</measure>`)
    .join("");
  const xml = `<score-partwise><part-list><score-part id="P1"><part-name>Tenor</part-name></score-part><score-part id="P2"><part-name>Bass</part-name></score-part></part-list><part id="P1">${body}</part>${
    parts > 1 ? `<part id="P2">${other}</part>` : ""
  }</score-partwise>`;
  return readScore("choir.xml", strToU8(xml));
}
const words = (song: Song, part: number) => song.tracks[part].map((n) => n.word);

test("verses split across voices go to every voice, once per pass through a strophic song", () => {
  const song = closed([
    note("E", 1, [["part1verse2", "2. Hear"]]) + note("F", 1, [["part1verse2", "us"]]) + backup(2) +
      note("C", 2, [["part1verse1", "1. Sing"]]) + note("D", 2, [["part1verse1", "now"]]),
    note("G", 1, [["part1verse2", "call"]], 2) + backup(2) + note("E", 2, [["part1verse1", "loud"]], 2),
  ]);
  assert.deepEqual(song.writtenBars, [0, 1, 0, 1]);
  assert.deepEqual(song.barLabels, ["1", "2"]);
  assert.deepEqual(words(song, 0), ["Sing", "now", "loud", "Hear", "us", "call"]);
  assert.deepEqual(words(song, 1), ["Sing", "now", "loud", "Hear", "us", "call"]);
  assert.match(song.assets[0].detail, /2 verses, sung through 2 times/);
  assert.deepEqual(passes(song), [1, 1, 2, 2]);
  assert.equal(versePeriod(song), 2);
  assert.equal(barContext(song, 2), "printed 1 · verse 2 of 2");
});

test("verses under a repeat take turns without repeating the song", () => {
  const song = closed([
    note("C", 1, [[1, "Day"], [2, "Night"]], 2),
    note("D", 1, [[1, "falls"], [2, "comes"]], 2) + `<barline><repeat direction="backward"/></barline>`,
    note("E", 1, [[1, "home"]], 2),
  ], 1);
  assert.deepEqual(song.writtenBars, [0, 1, 0, 1, 2]);
  assert.deepEqual(words(song, 0), ["Day", "falls", "Night", "comes", "home"]);
});

test("placement lines that do not stack under the first verse stay with it", () => {
  // Sibelius exports chorus and above-staff text as line 6.
  const song = closed([
    note("C", 1, [[1, "Land"]]) + note("D", 1, [[1, "of"]]),
    note("E", 1, [["part1verse6", "ours"]], 2),
  ]);
  assert.equal(song.boundaries.length - 1, 2);
  assert.deepEqual(words(song, 0), ["Land", "of", "ours"]);
  assert.doesNotMatch(song.assets[0].detail, /verses/);
});

test("durations and pitches read and print in the dump notation", () => {
  assert.deepEqual([4, 1.5, 0.75, 1 / 3, 2.5, 0.1].map(formatDuration), ["w", "q.", "e.", "1/3", "5/2", "1/10"]);
  assert.deepEqual(["h", "q.", "e..", "1/3", "1.5", "x"].map(parseDuration), [2, 1.5, 0.875, 1 / 3, 1.5, undefined]);
  assert.deepEqual(parsePitch("F#4"), { name: "F♯4", line: 31, midi: 66 });
  assert.equal(parsePitch("Bbb3")?.midi, 57);
  assert.equal(parsePitch("H4"), undefined);
  assert.match(dumpSong(demo, [0, 0]), /Soprano +notes {2}E4\/q E4\/q F4\/q G4\/q\n +words {2}Joy- ful, joy- ful,/);
});

const changes = (list: object[]) => ({ song: demo.id, revision: demo.revision, changes: list });

test("a changeset copied from the dump changes nothing", () => {
  const bar = barTokens(demo, demo.tracks[1], 9);
  const { diff } = applyChangeset(demo, changes([
    { why: "round trip", voices: "Alto", bars: 10, notes: bar.notes.join(" "), lyrics: bar.words.join(" ") },
  ]));
  assert.deepEqual(diff, []);
});

test("lyrics are checked bar by bar and notes keep the syllables at their onsets", () => {
  const { tracks, diff } = applyChangeset(demo, changes([
    { why: "PDF p.1", voices: ["Soprano", "Bass"], bars: "9-10", lyrics: "Melt the clouds of | sin and _ sad- ness!" },
    { why: "PDF p.1 alto", voices: "Alto", bars: 10, notes: "B3/q C4/q D4/h" },
  ]));
  assert.equal(tracks[0].find((n) => n.bar === 9 && n.start === 39)?.word, "ness!");
  assert.equal(tracks[0].find((n) => n.bar === 9 && n.start === 37.5)?.word, "");
  assert.deepEqual(tracks[1].filter((n) => n.bar === 9).map((n) => [n.name, n.word]), [
    ["B3", "sin"], ["C4", "and"], ["D4", "sad-"],
  ]);
  assert.deepEqual(diff.map((d) => d.voice + d.bar), ["Soprano9", "Alto9", "Bass9"]);
  assert.throws(
    () => applyChangeset(demo, changes([{ why: "x", voices: "all", bars: 9, lyrics: "Melt the clouds" }])),
    /Change 1 .*Soprano: the change has 4 attack\(s\) but 3 syllable\(s\)/,
  );
  assert.throws(() => applyChangeset(demo, changes([{ why: "x", voices: "Alto", bars: 9, notes: "C4/h" }])), /adds up to 2/);
  assert.throws(() => applyChangeset(demo, changes([{ why: "x", voices: "Alt", bars: 9, notes: "C4/w" }])), /Unknown voice/);
  assert.throws(() => applyChangeset(demo, { ...changes([{ why: "x", voices: "Alto", bars: 9, notes: "C4/w" }]), revision: 9 }), /revision 9/);
  assert.throws(() => applyChangeset(demo, changes([{ voices: "Alto", bars: 9, notes: "C4/w" }])), ChangesetError);
});

test("ties cross barlines only inside a change", () => {
  const { tracks } = applyChangeset(demo, changes([
    { why: "tie", voices: "Tenor", bars: "11-12", notes: "G3/h G3/h~ | ~/q G3/q G3/h" },
  ]));
  const tied = tracks[2].find((n) => n.start === 42)!;
  assert.equal(tied.duration, 3);
  assert.deepEqual(barTokens({ ...demo, tracks }, tracks[2], 11).notes, ["~/q", "G3/q", "G3/h"]);
  assert.throws(
    () => applyChangeset(demo, changes([{ why: "x", voices: "Tenor", bars: 11, notes: "G3/h G3/h~" }])),
    /ties into played bar 12/,
  );
  const held = { ...demo, tracks };
  assert.throws(
    () => applyChangeset(held, changes([{ why: "x", voices: "Tenor", bars: 12, notes: "G3/q G3/q G3/h" }])),
    /starts with a note tied from bar 11|a note is tied into this bar/,
  );
});

test("printed bars and verses address the played timeline", () => {
  const song = { ...closed([
    note("E", 1, [[2, "Hear"]]) + note("F", 1, [[2, "us"]]) + backup(2) + note("C", 2, [[1, "Sing"]]) + note("D", 2, [[1, "now"]]),
    note("G", 1, [[2, "call"]], 2) + backup(2) + note("E", 2, [[1, "loud"]], 2),
  ]), id: "strophic" };
  const base = { song: "strophic", revision: 1 };
  assert.throws(() => applyChangeset(song, { ...base, changes: [{ why: "x", voices: "all", bars: 1, lyrics: "a b" }] }), /verse: 1–2/);
  const sung = applyChangeset(song, { ...base, changes: [
    { why: "verse 2 text", voices: ["Tenor", "Tenor 2"], bars: "1-2", verse: 2, lyrics: "Hear us | sing" },
    { why: "wrong note", voices: "Tenor", bars: 2, notes: "A4/h" },
  ] });
  assert.deepEqual(sung.tracks[0].map((n) => n.word), ["Sing", "now", "loud", "Hear", "us", "sing"]);
  assert.deepEqual(sung.tracks[0].filter((n) => n.bar % 2).map((n) => n.name), ["A4", "A4"]);
  assert.throws(() => applyChangeset(song, { ...base, changes: [{ why: "x", voices: "Tenor", bars: 1, verse: 3, notes: "C4/h" }] }), /no verse 3/);
});

test("note edits follow a repeat and each pass keeps its syllables", () => {
  const song = closed([note("C", 1, [[1, "Day"], [2, "Night"]], 2) + `<barline><repeat direction="backward"/></barline>`], 1);
  const edited = song.tracks[0].map((n, i) => (i === 0 ? { ...n, ...parsePitch("D4")! } : n));
  const linked = linkRepeats(song, song.tracks[0], edited);
  assert.deepEqual(linked.map((n) => [n.name, n.word]), [["D4", "Day"], ["D4", "Night"]]);
  const lyric = song.tracks[0].map((n, i) => (i === 1 ? { ...n, word: "Dusk" } : n));
  assert.equal(linkRepeats(song, song.tracks[0], lyric), lyric);
});

test("plans validate and describe their changes", () => {
  const plan = buildPlan(demo, changes([{ why: "Alto in bar 1", voices: "Alto", bars: 1, notes: "C4/q C4/q C4/q D4/q" }]), "https://example.test");
  assert.equal(planSchema.parse(plan).baseRevision, 1);
  assert.match(planText(plan), /- notes {2}C4\/q C4\/q C4\/q E4\/q\n {4}\+ notes {2}C4\/q C4\/q C4\/q D4\/q/);
  const { left, right } = compare(["a", "b", "c"], ["a", "x", "c"]);
  assert.deepEqual([left.map((m) => m.changed), right.map((m) => m.changed)], [[false, true, false], [false, true, false]]);
});
