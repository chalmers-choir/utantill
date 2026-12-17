import test from "node:test";
import assert from "node:assert/strict";
import { strToU8 } from "fflate";
import { readScore } from "../apps/api/src/features/library/importer";
import { compareTitles } from "../apps/api/src/features/library/routes";
import { notation } from "@utantill/core/keySignature";
import { frequency } from "@utantill/core/music";
import { layoutScore } from "../apps/web/src/features/practice/engraving";
import { Practice } from "../apps/web/src/features/practice/engine";

function score(bars: (part: number) => string) {
  const parts = [1, 2, 3, 4].map(i => `<part id="${i}">${bars(i)}</part>`);
  return readScore("choir.xml", strToU8(`<score-partwise>${parts.join("")}</score-partwise>`));
}
const note = (duration: number, alter = 0, voice = 1) =>
  `<note><pitch><step>C</step><alter>${alter}</alter><octave>4</octave></pitch>
   <duration>${duration}</duration><voice>${voice}</voice></note>`;
const time = (beats: number, unit = 4) =>
  `<attributes><time><beats>${beats}</beats><beat-type>${unit}</beat-type></time></attributes>`;

test("double accidentals retain source spelling, pitch and cancellation", () => {
  const song = score(() => `<measure>${note(1, 2)}${note(1, 2)}${note(1)}${note(1, -2)}</measure>`);
  const track = song.tracks[0];
  assert.deepEqual(track.map(n => n.midi), [62, 62, 60, 58]);
  assert.deepEqual(track.map(n => n.name), ["C𝄪4", "C𝄪4", "C4", "C𝄫4"]);
  assert.deepEqual(notation(song.key).staff(track).map(n => n.accidental), ["𝄪", "", "♮", "𝄫"]);
  assert.throws(() => score(() => `<measure>${note(1, 0.5)}</measure>`), /Unsupported pitch/);
});

test("shared meter changes follow repeats, engraving and click accents", () => {
  const song = score(i => `<measure>${time(5, 8)}${note(2.5)}</measure>
    <measure>${i === 1 ? time(3) : ""}${note(3)}<barline><repeat direction="backward"/></barline></measure>`);
  assert.deepEqual(song.boundaries, [0, 2.5, 5.5, 8, 11]);
  assert.deepEqual(song.meters, [[5, 8], [3, 4], [5, 8], [3, 4]]);
  assert.deepEqual([...layoutScore(song, 80).meterChanges], [2.5, 5.5, 8]);
  const e = new Practice(() => {});
  e.load(song);
  e.click = true;
  e.bpm = 60;
  e.context = { currentTime: 20 } as AudioContext;
  const accents: number[] = [];
  e.tone = (channel, hz, at) => { if (channel === 4 && hz === 1450) accents.push(at); };
  e.schedule();
  assert.deepEqual(accents, [0, 2.5, 5.5, 8]);
  assert.throws(() => score(i => `<measure>${time(i)}${note(1)}</measure>`), /Conflicting/);
  const free = score(() => `<measure>${note(4)}</measure><measure>${time(2)}${note(3)}</measure>`);
  assert.deepEqual(free.boundaries, [0, 4, 7]);
  assert.throws(() => score(i => `<measure>${note(i === 1 ? 5 : 4)}</measure>`), /out of sync at measure 1/);
});

test("temporary splits preserve four targets, aligned chords and independent backing rhythm", () => {
  const split = (d: number) => `<backup><duration>4</duration></backup>${note(d, 1, 2)}`;
  const bar = (extra = "") => `<measure>${note(4)}${extra}</measure>`;
  const song = score(i => bar(i === 1 ? split(4) : i === 2 ? split(2) : "") + bar());
  assert.equal(song.tracks.length, 4);
  assert.equal(song.tracks[0][0].extra?.[0].midi, 61);
  assert.equal(song.backing?.[0].notes[0].duration, 2);
  const e = new Practice(() => {});
  e.load(song);
  e.bpm = 60;
  e.context = { currentTime: 0 } as AudioContext;
  const calls: number[][] = [];
  e.tone = (channel, hz, at, duration) => { if (hz === frequency(61)) calls.push([channel, at, duration]); };
  e.schedule();
  assert.deepEqual(calls, [[0, 0, 4 * 0.94], [1, 0, 2 * 0.94]]);
  const full = score(i => bar(i === 1 ? split(4) : "").repeat(2));
  assert.equal(full.tracks.length, 5);
  assert.equal(new Set(full.voices).size, 5);
  assert.equal(full.tracks[1][1].midi, 61);
});

test("numbered titles sort numerically before unnumbered titles", () => {
  const titles = ["Ode", "100. Song", "10. Song", "2. Song", "135.III. Song", "135.II. Song"];
  assert.deepEqual(titles.map(title => ({ title })).sort(compareTitles).map(s => s.title),
    ["2. Song", "10. Song", "100. Song", "135.II. Song", "135.III. Song", "Ode"]);
});

const sung = (duration: number, lyrics: Record<number, string>, tie?: "start" | "stop") =>
  `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${duration}</duration>
   ${tie ? `<tie type="${tie}"/>` : ""}<voice>1</voice>
   ${Object.entries(lyrics).map(([v, t]) => `<lyric number="${v}"><text>${t}</text></lyric>`).join("")}</note>`;
const played = (song: ReturnType<typeof score>, track: number) =>
  song.boundaries.slice(1).map((end, bar) => song.tracks[track]
    .filter(n => n.start >= song.boundaries[bar] && n.start < end)
    .map(n => `${n.duration}:${n.word}`).join(" "));

test("a tie splits in the verses that sing a syllable on its second note", () => {
  // Verse 1 sings "a b" across the tie, verse 2 holds "x" through it.
  const song = score(i => `<measure>${i === 1
    ? sung(1, { 1: "a", 2: "x" }, "start") + sung(1, { 1: "b" }, "stop") + sung(2, { 1: "c", 2: "y" })
    : sung(1, {}, "start") + sung(1, {}, "stop") + sung(2, {})}</measure>`);
  assert.equal(song.boundaries.length, 3);
  for (const track of [0, 3]) assert.deepEqual(played(song, track), ["1:a 1:b 2:c", "2:x 2:y"]);
});

test("a tie with no syllable on its second note stays one note in every verse", () => {
  const song = score(() => `<measure>${sung(1, { 1: "a", 2: "x" })}${sung(2, { 1: "b", 2: "y" }, "start")}</measure>
    <measure>${sung(1, {}, "stop")}${sung(3, { 1: "c", 2: "z" })}</measure>`);
  assert.deepEqual(song.tracks[0].map(n => `${n.duration}:${n.word}`),
    ["1:a", "3:b", "3:c", "1:x", "3:y", "3:z"]);
});

test("a dynamic printed before the verse number is not sung", () => {
  const song = score(() => `<measure>${sung(4, { 1: "f 1. Jag", 2: "mf  2. Du" })}</measure>`);
  assert.deepEqual(song.tracks[0].map(n => n.word), ["Jag", "Du"]);
});

test("a voice with its own words holds its tie where another voice splits", () => {
  const song = score(i => `<measure>${i === 1
    ? sung(1, { 1: "a" }, "start") + sung(1, { 1: "b" }, "stop") + sung(2, { 1: "c" })
    : i === 2 ? sung(1, { 1: "o" }, "start") + sung(1, {}, "stop") + sung(2, { 1: "p" })
    : sung(2, {}) + sung(2, {})}</measure>`);
  assert.deepEqual(played(song, 0), ["1:a 1:b 2:c"]);
  assert.deepEqual(played(song, 1), ["2:o 2:p"]);
});

test("volta endings play only in the passes they list", () => {
  const bar = (marks = "") => `<measure>${note(4)}<barline>${marks}</barline></measure>`;
  const ending = (n: string, repeat = "") =>
    bar(`<ending number="${n}" type="start"/><ending number="${n}" type="stop"/>${repeat}`);
  const back = '<repeat direction="backward"/>';
  const song = score(() => bar() + bar('<repeat direction="forward"/>') + ending("1, 2") +
    ending("1", back) + ending("2", back) + ending("3") + bar());
  assert.deepEqual(song.writtenBars, [0, 1, 2, 3, 1, 2, 4, 1, 5, 6]);
});

test("printed verse labels and footnote marks are not sung", () => {
  const song = score(() => `<measure>${sung(1, { 1: "1. Kri", 3: "2. Och" })}${sung(1, { 1: "(mf) 3. Men" })}${
    sung(1, { 1: "1.\tNos" })}${sung(1, { 1: "lin,*" })}</measure><measure>${sung(4, { 1: "*) stam" })}</measure>`);
  assert.deepEqual(song.tracks[0].slice(0, 5).map(n => n.word), ["Kri", "Men", "Nos", "lin,", "stam"]);
  assert.ok(song.tracks[0].some(n => n.word === "Och"));
});

const slurred = (duration: number, lyrics: Record<number, string>, slur?: "start" | "stop") =>
  sung(duration, lyrics).replace("</note>", slur ? `<notations><slur type="${slur}"/></notations></note>` : "</note>");

test("a voice without words borrows from the voice that shares its rhythm", () => {
  // Parts 1 and 3 share a rhythm; part 2 sings other words at the same attacks.
  const song = score(i => `<measure>${i === 1 ? sung(2, { 1: "a" }) + sung(2, { 1: "b" })
    : i === 2 ? sung(1, { 1: "x" }) + sung(1, { 1: "y" }) + sung(2, { 1: "z" })
    : sung(2, {}) + sung(2, {})}</measure>`);
  assert.deepEqual(played(song, 2), ["2:a 2:b"]);
});

test("a melisma on a voice's own syllable does not borrow another voice's words", () => {
  const song = score(i => `<measure>${i === 1
    ? sung(1, { 1: "a" }) + sung(0.5, { 1: "b" }) + sung(0.5, { 1: "d" }) + sung(2, { 1: "c" })
    : slurred(1, { 1: "ah" }, "start") + slurred(1, {}, "stop") + sung(2, {})}</measure>`);
  assert.deepEqual(played(song, 1), ["1:ah 1: 2:c"]);
});
