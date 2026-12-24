import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { importBundle, importScore } from "../../apps/api/src/features/library/import";
import { playOrder, TPQ, type Performance } from "@utantill/core/score";
import type { ImportOverrides } from "@utantill/core/api";

type Part = { name?: string; instrument?: string; staves?: number };
function xml(bars: (part: number) => string, parts: Part[] = [{}, {}, {}, {}], head = "") {
  const list = parts.map(
    (p, i) =>
      `<score-part id="P${i + 1}"><part-name>${p.name ?? ""}</part-name>${
        p.instrument
          ? `<score-instrument id="I${i}"><instrument-name>${p.instrument}</instrument-name></score-instrument>`
          : ""
      }</score-part>`,
  );
  const body = parts.map((_, i) => `<part id="P${i + 1}">${bars(i + 1)}</part>`);
  return `<score-partwise>${head}<part-list>${list.join("")}</part-list>${body.join("")}</score-partwise>`;
}
const load = (bars: (part: number) => string, overrides: ImportOverrides = {}, parts?: Part[], head?: string) =>
  importScore("choir.xml", strToU8(xml(bars, parts, head)), overrides);

const note = (duration: number, alter = 0, voice = 1, step = "C", octave = 4) =>
  `<note><pitch><step>${step}</step><alter>${alter}</alter><octave>${octave}</octave></pitch>
   <duration>${duration}</duration><voice>${voice}</voice></note>`;
const time = (beats: number, unit = 4) =>
  `<attributes><time><beats>${beats}</beats><beat-type>${unit}</beat-type></time></attributes>`;
const sung = (duration: number, lyrics: Record<number, string>, tie?: "start" | "stop") =>
  `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${duration}</duration>
   ${tie ? `<tie type="${tie}"/>` : ""}<voice>1</voice>
   ${Object.entries(lyrics)
     .map(([v, t]) => `<lyric number="${v}"><text>${t}</text></lyric>`)
     .join("")}</note>`;
const slurred = (duration: number, lyrics: Record<number, string>, slur?: "start" | "stop") =>
  sung(duration, lyrics).replace("</note>", slur ? `<notations><slur type="${slur}"/></notations></note>` : "</note>");
// Duration and word of each note, per played bar.
const played = (p: Performance, track: number) =>
  p.boundaries.slice(1).map((end, bar) =>
    p.tracks[track]
      .filter((n) => n.start >= p.boundaries[bar] && n.start < end)
      .map((n) => `${n.duration}:${n.word}`)
      .join(" "),
  );

describe("parse", () => {
  test("double accidentals retain source spelling and pitch", () => {
    const { performance } = load(() => `<measure>${note(1, 2)}${note(1, 2)}${note(1)}${note(1, -2)}</measure>`);
    expect(performance.tracks[0].map((n) => n.midi)).toEqual([62, 62, 60, 58]);
    expect(performance.tracks[0].map((n) => n.name)).toEqual(["C𝄪4", "C𝄪4", "C4", "C𝄫4"]);
    expect(() => load(() => `<measure>${note(1, 0.5)}</measure>`)).toThrow(/Unsupported pitch/);
  });

  test("shared meter changes follow repeats; measures keep their written length", () => {
    const { score, performance } = load(
      (i) => `<measure>${time(5, 8)}${note(2.5)}</measure>
      <measure>${i === 1 ? time(3) : ""}${note(3)}<barline><repeat direction="backward"/></barline></measure>`,
    );
    expect(performance.boundaries).toEqual([0, 2.5, 5.5, 8, 11]);
    expect(performance.meters).toEqual([
      [5, 8],
      [3, 4],
      [5, 8],
      [3, 4],
    ]);
    expect(score.measures.map((m) => m.length)).toEqual([2.5 * TPQ, 3 * TPQ]);
    expect(score.measures[1].repeatEnd).toBe(2);
    expect(() => load((i) => `<measure>${time(i)}${note(1)}</measure>`)).toThrow(/Conflicting/);
    expect(
      load(() => `<measure>${note(4)}</measure><measure>${time(2)}${note(3)}</measure>`).performance.boundaries,
    ).toEqual([0, 4, 7]);
    expect(() => load((i) => `<measure>${note(i === 1 ? 5 : 4)}</measure>`)).toThrow(/out of sync at measure 1/);
  });

  test("triplets in divisions that cannot express them snap to exact ticks", () => {
    const triplet = (d: number) =>
      `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${d}</duration><voice>1</voice></note>`;
    const { score, decisions } = load(
      () =>
        `<measure><attributes><divisions>256</divisions></attributes>${triplet(85)}${triplet(85)}${triplet(86)}${triplet(768)}</measure>`,
    );
    expect(score.parts[0].voices[0].notes.map((n) => n.duration)).toEqual([TPQ / 3, TPQ / 3, TPQ / 3, 3 * TPQ]);
    expect(decisions.some((d) => d.key === "durations")).toBe(true);
  });

  test("ids are stable and deterministic", () => {
    const bars = () => `<measure>${sung(4, { 1: "a" })}</measure><measure>${sung(4, { 1: "b" })}</measure>`;
    const a = load(bars).score,
      b = load(bars).score;
    expect(a).toEqual(b);
    expect(a.measures.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(a.parts.map((p) => p.id)).toEqual(["P1", "P2", "P3", "P4"]);
    expect(a.parts[1].voices[0].id).toBe("P2V1");
    expect(a.parts[0].voices[0].notes.map((n) => n.id)).toEqual(["n1", "n2"]);
  });
});

describe("voices", () => {
  test("named SATB parts are reordered; unnamed parts get SATB in score order", () => {
    const names = ["Bass", "Tenor", "Alto", "Soprano"];
    const bars = (i: number) => `<measure>${note(4, 0, 1, "C", 6 - i)}</measure>`;
    const named = load(
      bars,
      {},
      names.map((name) => ({ name })),
    );
    expect(named.performance.voices).toEqual(["Soprano", "Alto", "Tenor", "Bass"]);
    expect(named.performance.tracks.map((t) => t[0].name)).toEqual(["C2", "C3", "C4", "C5"]);
    expect(named.score.parts.map((p) => p.clef)).toEqual(["treble", "treble", "treble8", "bass"]);
    expect(load(bars).performance.voices).toEqual(["Soprano", "Alto", "Tenor", "Bass"]);
    const custom = load(
      bars,
      {},
      ["Sopran 1", "Sopran 2", "Alt 1", "Alt 2"].map((name) => ({ name })),
    );
    expect(custom.performance.voices).toEqual(["Sopran 1", "Sopran 2", "Alt 1", "Alt 2"]);
    expect(
      load(
        bars,
        { voicing: "satb" },
        ["Sopran 1", "Sopran 2", "Alt 1", "Alt 2"].map((name) => ({ name })),
      ).performance.voices,
    ).toEqual(["Soprano", "Alto", "Tenor", "Bass"]);
  });

  test("two tenor and bass staves with two voices each are TTBB, with a pickup and a volta", () => {
    const measure = (step: string, mark = "", dur = 4) =>
      `<measure><attributes><divisions>1</divisions></attributes>${note(dur, 0, 1, step, 3)}<backup><duration>${dur}</duration></backup>${note(dur, 0, 2, "C", 3)}${mark}</measure>`;
    const bars = () =>
      measure("C", "", 1) +
      measure("D") +
      measure("E", '<barline><ending number="1" type="start"/><repeat direction="backward"/></barline>') +
      measure("F");
    const { performance } = load(bars, {}, [{ name: "Tenor" }, { name: "Bass" }]);
    expect(performance.voices).toEqual(["Tenor 1", "Tenor 2", "Bass 1", "Bass 2"]);
    expect(performance.boundaries).toEqual([0, 1, 5, 9, 10, 14, 18]);
    expect(performance.tracks[0].map((n) => n.name)).toEqual(["C3", "D3", "E3", "C3", "D3", "F3"]);
  });

  test("Sibelius tenor octave and transposing instruments", () => {
    const tenor = (transpose: string) => () =>
      `<measure><attributes><transpose>${transpose}</transpose><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>${note(4, 0, 1, "D", 4)}</measure>`;
    const octave = "<diatonic>-7</diatonic><chromatic>-12</chromatic>";
    const sibelius = "<identification><encoding><software>Sibelius 20.9.0</software></encoding></identification>";
    expect(load(tenor(octave), {}, [{ name: "Tenor" }], sibelius).performance.tracks[0][0].name).toBe("D4");
    expect(load(tenor(octave), {}, [{ name: "Tenor" }]).performance.tracks[0][0].name).toBe("D3");
    const clarinet = load(tenor("<diatonic>-1</diatonic><chromatic>-2</chromatic>"), {}, [{ name: "Tenor" }]);
    expect(clarinet.performance.tracks[0][0].name).toBe("C4");
    expect(clarinet.decisions.find((d) => d.key === "transpose:P1")?.severity).toBe("warning");
  });

  test("temporary splits become chord pitches or a divisi voice of the host part", () => {
    const split = (d: number) => `<backup><duration>4</duration></backup>${note(d, 1, 2)}`;
    const bar = (extra = "") => `<measure>${note(4)}${extra}</measure>`;
    const bars = (i: number) => bar(i === 1 ? split(4) : i === 2 ? split(2) : "") + bar();
    const { score, performance, decisions } = load(bars);
    expect(performance.lines.filter((l) => !l.divisi).length).toBe(4);
    expect(performance.tracks[0][0].extra?.[0].midi).toBe(61);
    const divisi = performance.lines.findIndex((l) => l.divisi);
    expect(performance.lines[divisi].part).toBe("P2");
    expect(performance.tracks[divisi].map((n) => [n.midi, n.duration])).toEqual([[61, 2]]);
    expect(score.parts[1].voices.map((v) => v.id)).toEqual(["P2V1", "P2V2"]);
    expect(decisions.find((d) => d.key === "divisi:P2:1:2")?.value).toBe("merge");
    // Overridden: the split is its own vocal line.
    expect(
      load(bars, { "divisi:P2:1:2": "line", "divisi:P1:1:2": "line" }).performance.lines.filter((l) => !l.divisi)
        .length,
    ).toBe(6);
    // A split heard in more than a tenth of the measures is a line of its own.
    const full = load((i) => bar(i === 1 ? split(4) : "").repeat(2));
    expect(full.performance.lines.length).toBe(5);
    expect(new Set(full.performance.voices).size).toBe(5);
  });

  test("piano and wordless grand staves are accompaniment, unless overridden", () => {
    const grand = `<measure><attributes><staves>2</staves></attributes>${note(4, 0, 1, "E")}<backup><duration>4</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>5</voice><staff>2</staff></note></measure>`;
    const bars = (i: number) => (i === 5 ? grand : `<measure>${sung(4, { 1: "la" })}</measure>`);
    for (const name of ["Piano", ""]) {
      const { score, performance, decisions } = load(bars, {}, [{}, {}, {}, {}, { name, staves: 2 }]);
      expect(performance.lines.length).toBe(4);
      expect(score.parts.filter((p) => p.role === "accompaniment").map((p) => p.clef)).toEqual(["treble", "treble"]);
      expect(performance.accompaniment.flat().map((n) => n.name)).toEqual(["E4", "C3"]);
      expect(decisions.find((d) => d.key === "role:P5")?.value).toBe("accompaniment");
    }
    const sung5 = load(bars, { "role:P5": "voice" }, [{}, {}, {}, {}, { name: "Piano" }]);
    expect(sung5.performance.lines.length).toBe(6);
    expect(sung5.performance.accompaniment).toEqual([]);
  });
});

describe("lyrics", () => {
  test("a tie splits in the verses that sing a syllable on its second note", () => {
    // Verse 1 sings "a b" across the tie, verse 2 holds "x" through it.
    const { performance, score } = load(
      (i) =>
        `<measure>${
          i === 1
            ? sung(1, { 1: "a", 2: "x" }, "start") + sung(1, { 1: "b" }, "stop") + sung(2, { 1: "c", 2: "y" })
            : sung(1, {}, "start") + sung(1, {}, "stop") + sung(2, {})
        }</measure>`,
    );
    expect(score.throughs).toBe(2);
    expect(performance.boundaries.length).toBe(3);
    for (const track of [0, 3]) expect(played(performance, track)).toEqual(["1:a 1:b 2:c", "2:x 2:y"]);
    // Shared syllables are written into the voice's own lyrics.
    expect(score.parts[3].voices[0].notes[0].lyrics?.["1"]?.text).toBe("a");
  });

  test("a tie with no syllable on its second note stays one note in every verse", () => {
    const { performance } = load(
      () => `<measure>${sung(1, { 1: "a", 2: "x" })}${sung(2, { 1: "b", 2: "y" }, "start")}</measure>
      <measure>${sung(1, {}, "stop")}${sung(3, { 1: "c", 2: "z" })}</measure>`,
    );
    expect(performance.tracks[0].map((n) => `${n.duration}:${n.word}`)).toEqual([
      "1:a",
      "3:b",
      "3:c",
      "1:x",
      "3:y",
      "3:z",
    ]);
  });

  test("printed verse labels, dynamics and footnote marks are not sung", () => {
    expect(
      load(() => `<measure>${sung(4, { 1: "f 1. Jag", 2: "mf  2. Du" })}</measure>`).performance.tracks[0].map(
        (n) => n.word,
      ),
    ).toEqual(["Jag", "Du"]);
    const { performance, decisions } = load(
      () =>
        `<measure>${sung(1, { 1: "1. Kri", 3: "2. Och" })}${sung(1, { 1: "(mf) 3. Men" })}${sung(1, {
          1: "1.\tNos",
        })}${sung(1, { 1: "lin,*" })}</measure><measure>${sung(4, { 1: "*) stam" })}</measure>`,
    );
    expect(performance.tracks[0].slice(0, 5).map((n) => n.word)).toEqual(["Kri", "Men", "Nos", "lin,", "stam"]);
    expect(performance.tracks[0].some((n) => n.word === "Och")).toBe(true);
    expect(decisions.some((d) => d.key === "verse-labels")).toBe(true);
  });

  test("a voice with its own words holds its tie where another voice splits", () => {
    const { performance } = load(
      (i) =>
        `<measure>${
          i === 1
            ? sung(1, { 1: "a" }, "start") + sung(1, { 1: "b" }, "stop") + sung(2, { 1: "c" })
            : i === 2
              ? sung(1, { 1: "o" }, "start") + sung(1, {}, "stop") + sung(2, { 1: "p" })
              : sung(2, {}) + sung(2, {})
        }</measure>`,
    );
    expect(played(performance, 0)).toEqual(["1:a 1:b 2:c"]);
    expect(played(performance, 1)).toEqual(["2:o 2:p"]);
  });

  test("a voice without words borrows from the voice that shares its rhythm", () => {
    const { performance } = load(
      (i) =>
        `<measure>${
          i === 1
            ? sung(2, { 1: "a" }) + sung(2, { 1: "b" })
            : i === 2
              ? sung(1, { 1: "x" }) + sung(1, { 1: "y" }) + sung(2, { 1: "z" })
              : sung(2, {}) + sung(2, {})
        }</measure>`,
    );
    expect(played(performance, 2)).toEqual(["2:a 2:b"]);
  });

  test("a melisma on a voice's own syllable does not borrow another voice's words", () => {
    const { performance } = load(
      (i) =>
        `<measure>${
          i === 1
            ? sung(1, { 1: "a" }) + sung(0.5, { 1: "b" }) + sung(0.5, { 1: "d" }) + sung(2, { 1: "c" })
            : slurred(1, { 1: "ah" }, "start") + slurred(1, {}, "stop") + sung(2, {})
        }</measure>`,
    );
    expect(played(performance, 1)).toEqual(["1:ah 1: 2:c"]);
  });

  test("a lyric line under verse 1 is a verse; an override makes it part of verse 1", () => {
    const bars = () =>
      `<measure>${sung(4, { 1: "a", 2: "b" })}</measure><measure>${sung(4, { 1: "c", 2: "d" })}</measure>`;
    const verses = load(bars);
    expect(verses.decisions.find((d) => d.key === "verse-line:2")?.value).toBe("verse");
    expect(verses.decisions.find((d) => d.key === "throughs")?.value).toBe("2");
    expect(played(verses.performance, 0)).toEqual(["4:a", "4:c", "4:b", "4:d"]);
    expect(played(load(bars, { "verse-line:2": "extend" }).performance, 0)).toEqual(["4:a", "4:c"]);
    expect(played(load(bars, { throughs: "1" }).performance, 0)).toEqual(["4:a", "4:c"]);
    // An unknown option is ignored.
    expect(load(bars, { "verse-line:2": "nonsense" }).score.throughs).toBe(2);
  });

  test("a line printed elsewhere extends verse 1", () => {
    const { performance, decisions } = load(
      () => `<measure>${sung(4, { 1: "a" })}</measure><measure>${sung(4, { 6: "b" })}</measure>`,
    );
    expect(decisions.find((d) => d.key === "verse-line:6")?.value).toBe("extend");
    expect(played(performance, 0)).toEqual(["4:a", "4:b"]);
  });
});

describe("form", () => {
  const bar = (marks = "", directions = "") => `<measure>${directions}${note(4)}<barline>${marks}</barline></measure>`;
  const words = (text: string, sound = "") =>
    `<direction><direction-type><words>${text}</words></direction-type>${sound}</direction>`;
  const order = (p: Performance) => p.writtenBars!.map((m) => m + 1);

  test("volta endings play only in the passes they list", () => {
    const ending = (n: string, repeat = "") =>
      bar(`<ending number="${n}" type="start"/><ending number="${n}" type="stop"/>${repeat}`);
    const back = '<repeat direction="backward"/>';
    const { performance } = load(
      () =>
        bar() +
        bar('<repeat direction="forward"/>') +
        ending("1, 2") +
        ending("1", back) +
        ending("2", back) +
        ending("3") +
        bar(),
    );
    expect(performance.writtenBars).toEqual([0, 1, 2, 3, 1, 2, 4, 1, 5, 6]);
  });

  test("D.C. al Fine from sound attributes or words", () => {
    for (const [fine, dc] of [
      [words("Fine", '<sound fine="yes"/>'), words("D.C. al Fine", '<sound dacapo="yes"/>')],
      [words("Fine"), words("D.C. al Fine")],
    ]) {
      const { score, performance, decisions } = load(() => bar() + bar("", fine) + bar() + bar("", dc));
      expect(order(performance)).toEqual([1, 2, 3, 4, 1, 2]);
      expect(score.measures[3].jump).toEqual({ to: "start", until: "fine" });
      expect(decisions.find((d) => d.key === "jump:m4")?.value).toBe("start-fine");
    }
    const off = load(() => bar() + bar("", words("Fine")) + bar() + bar("", words("D.C. al Fine")), {
      "jump:m4": "off",
    });
    expect(order(off.performance)).toEqual([1, 2, 3, 4]);
  });

  test("D.S. al Coda with segno and coda signs", () => {
    const segno = `<direction><direction-type><segno/></direction-type></direction>`;
    const coda = `<direction><direction-type><coda/></direction-type></direction>`;
    const { performance } = load(
      () => bar() + bar("", segno) + bar("", coda) + bar("", words("D.S. al Coda")) + bar("", words("Coda")) + bar(),
    );
    expect(order(performance)).toEqual([1, 2, 3, 4, 2, 3, 5, 6]);
  });

  test("a repeated tempo mark is kept only where an ending or coda can skip the one before", () => {
    const tempo = (bpm: number) => `<direction><sound tempo="${bpm}"/></direction>`;
    const ending = (n: number) => `<ending number="${n}" type="start"/><ending number="${n}" type="stop"/>`;
    const { score } = load(
      () =>
        bar("", tempo(90)) +
        bar("", tempo(90)) +
        bar(ending(1) + '<repeat direction="backward"/>', tempo(60)) +
        bar(ending(2), tempo(60)) +
        bar("", tempo(60)),
    );
    expect(score.tempos).toEqual([
      { m: 2, offset: 0, bpm: 60 },
      { m: 3, offset: 0, bpm: 60 },
    ]);
  });

  test("tempo marks; a missing opening mark is assumed", () => {
    const metronome = (bpm: number) =>
      `<direction><direction-type><metronome><beat-unit>half</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type></direction>`;
    const { score } = load((i) =>
      i === 1 ? bar("", metronome(40)) + bar("", '<direction><sound tempo="120"/></direction>') : bar() + bar(),
    );
    expect(score.bpm).toBe(80);
    expect(score.tempos).toEqual([{ m: 1, offset: 0, bpm: 120 }]);
    const assumed = load(() => bar());
    expect(assumed.score.bpm).toBe(88);
    expect(assumed.decisions.find((d) => d.key === "tempo")?.severity).toBe("warning");
    expect(playOrder(assumed.score).length).toBe(1);
  });
});

describe("bundles", () => {
  const archive = readFileSync("apps/web/public/example-choir.zip");
  const files = unzipSync(archive);
  const score = files["Evening Bells.musicxml"];

  test("a ZIP holds one score, plain or MXL", async () => {
    const mxl = zipSync({
      "META-INF/container.xml": strToU8(
        '<container><rootfiles><rootfile full-path="music.xml"/></rootfiles></container>',
      ),
      "music.xml": score,
    });
    for (const contents of [{ "a.xml": score }, { "a.mxl": mxl }] as Record<string, Uint8Array>[]) {
      const { score: s, assets } = await importBundle(zipSync(contents));
      expect(s.title).toBe("Evening Bells");
      expect(s.measures[0].time).toEqual({ beats: 3, unit: 4 });
      expect(assets[0].status).toBe("score");
    }
    expect(importBundle(zipSync({ "test.mid": files["Evening Bells.mid"] }))).rejects.toThrow(/exactly one/);
  });

  test("MIDI matching checks pitches and beat positions and detects wrong tempo", async () => {
    expect((await importBundle(archive)).assets.find((a) => a.file.endsWith(".mid"))?.status).toBe("matched");
    for (const changed of [
      strFromU8(score).replaceAll("<step>E</step>", "<step>F</step>"),
      strFromU8(score).replaceAll('tempo="90"', 'tempo="110"'),
    ]) {
      const { assets } = await importBundle(zipSync({ ...files, "Evening Bells.musicxml": strToU8(changed) }));
      expect(assets.find((a) => a.file.endsWith(".mid"))?.status).toBe("mismatch");
    }
  });
});
