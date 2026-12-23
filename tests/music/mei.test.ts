// oxlint-disable-next-line typescript/triple-slash-reference -- types that only apps/api installs
/// <reference path="../../apps/api/node_modules/@xmldom/xmldom/index.d.ts" />
import { describe, expect, test } from "bun:test";
import { demo } from "@utantill/core/music";
import { fromLegacy, SCHEMA_VERSION, TPQ, toMei, type Score } from "@utantill/core/score";

const q = TPQ;
// xmldom is a dependency of the API, not of the tests.
const xmldom = "../../apps/api/node_modules/@xmldom/xmldom/lib/index.js";
const { DOMParser, onErrorStopParsing }: typeof import("@xmldom/xmldom") = await import(xmldom);
const parse = (xml: string) => new DOMParser({ onError: onErrorStopParsing }).parseFromString(xml, "text/xml");
const count = (doc: ReturnType<typeof parse>, tag: string) => doc.getElementsByTagName(tag).length;
const all = (doc: ReturnType<typeof parse>, tag: string) => Array.from(doc.getElementsByTagName(tag));

// |: 1 [1. 2 :|] [2. 3] 4 (3/4, D.S. al Fine) with a triplet, a tied chord,
// a duration that needs a tie, two verses and a divisi voice.
const score: Score = {
  schemaVersion: SCHEMA_VERSION,
  title: "Hymn & co",
  composer: "Anon",
  bpm: 90,
  throughs: 1,
  tempos: [
    { m: 0, offset: 0, bpm: 90 },
    { m: 3, offset: q, bpm: 70, ramp: q },
  ],
  measures: [
    {
      id: "m1",
      label: "1",
      length: 2 * q,
      time: { beats: 2, unit: 4 },
      key: { fifths: -2, mode: "major" },
      repeatStart: true,
      segno: true,
    },
    { id: "m2", label: "2", length: 2 * q, ending: [1], repeatEnd: 2 },
    { id: "m3", label: "3", length: 2 * q, ending: [2], fine: true },
    {
      id: "m4",
      label: "4",
      length: 3 * q,
      time: { beats: 3, unit: 4 },
      key: { fifths: 2, mode: "minor" },
      jump: { to: "segno", until: "fine" },
    },
  ],
  parts: [
    {
      id: "P1",
      name: "Soprano",
      role: "voice",
      clef: "treble8",
      voices: [
        {
          id: "S",
          name: "Soprano",
          notes: [
            {
              id: "a",
              m: 0,
              offset: 0,
              duration: q / 3,
              pitches: [{ step: "B", alter: -1, octave: 4 }],
              lyrics: { "1": { text: "Hal", syllabic: "begin" }, "2": { text: "Oh", syllabic: "single" } },
            },
            {
              id: "b",
              m: 0,
              offset: q / 3,
              duration: q / 3,
              pitches: [{ step: "B", alter: 0, octave: 4 }],
              lyrics: { "1": { text: "le", syllabic: "middle" } },
            },
            {
              id: "c",
              m: 0,
              offset: (2 * q) / 3,
              duration: q / 3,
              pitches: [{ step: "B", alter: 0, octave: 4 }],
              lyrics: { "1": { text: "lu", syllabic: "end", extend: true } },
            },
            {
              id: "d",
              m: 0,
              offset: q,
              duration: q,
              pitches: [
                { step: "C", alter: 0, octave: 5 },
                { step: "E", alter: -1, octave: 5 },
              ],
              tie: true,
            },
            {
              id: "e",
              m: 1,
              offset: 0,
              duration: 2 * q,
              pitches: [
                { step: "C", alter: 0, octave: 5 },
                { step: "E", alter: -1, octave: 5 },
              ],
            },
            { id: "f", m: 2, offset: 0, duration: (5 * q) / 4, pitches: [{ step: "F", alter: 1, octave: 4 }] },
            { id: "g", m: 3, offset: 0, duration: q, pitches: [{ step: "D", alter: 0, octave: 4 }] },
          ],
        },
        {
          id: "S2",
          name: "Soprano 2",
          notes: [{ id: "h", m: 3, offset: 0, duration: 3 * q, pitches: [{ step: "A", alter: 0, octave: 3 }] }],
        },
      ],
    },
    { id: "P2", name: "Piano", role: "accompaniment", clef: "bass", voices: [{ id: "L", name: "LH", notes: [] }] },
  ],
};

describe("toMei", () => {
  test("writes the demo as one staff per part with a verse per syllable", () => {
    const written = fromLegacy(demo);
    const notes = written.parts.flatMap((p) => p.voices.flatMap((v) => v.notes));
    const doc = parse(toMei(written));
    expect(doc.documentElement!.getAttribute("meiversion")).toBe("5.0");
    expect(count(doc, "staffDef")).toBe(4);
    expect(count(doc, "measure")).toBe(16);
    expect(count(doc, "note")).toBe(notes.length);
    expect(count(doc, "syl")).toBe(notes.filter((n) => n.lyrics).length);
    expect(all(doc, "label").map((l) => l.textContent)).toEqual(["Soprano", "Alto", "Tenor", "Bass"]);
  });

  test("writes form, signatures, tuplets, ties, accidentals and verses", () => {
    const doc = parse(toMei(score));
    const measures = all(doc, "measure");
    expect(measures.map((m) => m.getAttribute("n"))).toEqual(["1", "2", "3", "4"]);
    expect(measures[0].getAttribute("left")).toBe("rptstart");
    expect(measures[1].getAttribute("right")).toBe("rptend");
    expect(measures[3].getAttribute("right")).toBe("end");
    expect(all(doc, "ending").map((e) => [e.getAttribute("n"), e.getElementsByTagName("measure").length])).toEqual([
      ["1", 1],
      ["2", 1],
    ]);
    expect(all(doc, "staffGrp").map((g) => g.getAttribute("symbol"))).toEqual([null, "bracket", "brace"]);
    expect(all(doc, "clef").map((c) => [c.getAttribute("shape"), c.getAttribute("dis")])).toEqual([
      ["G", "8"],
      ["F", null],
    ]);
    expect(all(doc, "keySig").map((k) => k.getAttribute("sig"))).toEqual(["2f", "2s"]);
    expect(all(doc, "meterSig").map((k) => k.getAttribute("count"))).toEqual(["2", "3"]);
    expect(all(doc, "repeatMark").map((r) => r.getAttribute("func"))).toEqual(["segno", "fine", "dalSegno"]);
    expect(all(doc, "tempo").map((t) => t.textContent)).toEqual(["♩ = 90", "rit. ♩ = 70"]);
    // Three triplet eighths in one bracket.
    const tuplets = all(doc, "tuplet");
    expect(tuplets.map((t) => [t.getAttribute("num"), t.getElementsByTagName("note").length])).toEqual([["3", 3]]);
    // B♭ is in the key; the B naturals need one sign.
    const bs = all(doc, "note").filter((n) => n.getAttribute("pname") === "b");
    expect(bs.map((n) => n.getAttribute("accid"))).toEqual([null, "n", null]);
    // The chord ties across the barline; 5/4 of a quarter is a tied quarter and sixteenth.
    expect(all(doc, "chord").map((c) => c.getAttribute("tie"))).toEqual(["i", "t"]);
    const fs = all(doc, "note").filter((n) => n.getAttribute("pname") === "f");
    expect(fs.map((n) => [n.getAttribute("dur"), n.getAttribute("tie"), n.getAttribute("accid")])).toEqual([
      ["4", "i", "s"],
      ["16", "t", null],
    ]);
    // Verses, word positions and connectors.
    const syls = all(doc, "syl").map((s) => [
      (s.parentNode as typeof s).getAttribute("n"),
      s.textContent,
      s.getAttribute("wordpos"),
      s.getAttribute("con"),
    ]);
    expect(syls).toEqual([
      ["1", "Hal", "i", "d"],
      ["2", "Oh", null, null],
      ["1", "le", "m", "d"],
      ["1", "lu", "t", "u"],
    ]);
    // The divisi voice is a second layer only where it sings; empty parts rest.
    expect(all(doc, "layer").filter((l) => l.getAttribute("n") === "2")).toHaveLength(1);
    expect(count(doc, "mRest")).toBe(4);
    expect(
      doc.getElementById?.("n-a") ?? all(doc, "note").find((n) => n.getAttribute("xml:id") === "n-a"),
    ).toBeTruthy();
  });

  test("escapes text", () => {
    const xml = toMei({ ...score, title: 'A <b> & "c"' });
    expect(parse(xml).getElementsByTagName("title")[0].textContent).toBe('A <b> & "c"');
  });
});
