import { TPQ } from "./ticks";
import type { Pitch } from "./pitch";
import { activeKeys, activeTimes } from "./unroll";
import type { Clef, Measure, Note, Score, Syllable } from "./types";

// MEI 5 for the written score, for engraving with Verovio. One staff per
// part, one layer per voice, repeats, endings and jumps as written.
// Durations that no single note value can show are drawn as tuplets or as
// tied notes. Element ids carry the score's ids: `m-<measure>`,
// `n-<note>` and `l-<voice>-<measure index>` for layers.

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const meiId = (prefix: string, id: string) => prefix + "-" + id.replace(/[^\w.-]/g, "_");
const attrs = (values: Record<string, string | number | undefined | false>) =>
  Object.entries(values)
    .filter(([, v]) => v !== undefined && v !== false && v !== "")
    .map(([k, v]) => ` ${k}="${escape(String(v))}"`)
    .join("");

type Value = { dur: number; dots: number };
const durs = [1, 2, 4, 8, 16, 32, 64, 128];
function plain(ticks: number): Value | undefined {
  for (const dur of durs) {
    const base = (4 * TPQ) / dur;
    for (const [dots, factor] of [1, 1.5, 1.75].entries()) if (ticks === base * factor) return { dur, dots };
  }
}
const ratios = [
  [3, 2],
  [5, 4],
  [6, 4],
  [7, 4],
  [7, 8],
  [9, 8],
] as const;
function tuplet(ticks: number) {
  for (const [num, numbase] of ratios) {
    const written = (ticks * num) / numbase;
    const value = Number.isInteger(written) ? plain(written) : undefined;
    if (value) return { num, numbase, written, ...value };
  }
}
// Plain values that add up to the ticks, longest first. A remainder shorter
// than a 128th is dropped.
function pieces(ticks: number): Value[] {
  const out: Value[] = [];
  for (const dur of durs) {
    const base = (4 * TPQ) / dur;
    while (ticks >= base) {
      out.push({ dur, dots: 0 });
      ticks -= base;
    }
  }
  return out;
}

const clefs: Record<Clef, Record<string, string | number>> = {
  treble: { shape: "G", line: 2 },
  treble8: { shape: "G", line: 2, dis: 8, "dis.place": "below" },
  bass: { shape: "F", line: 4 },
};
const keySig = (fifths: number) => (fifths ? Math.abs(fifths) + (fifths > 0 ? "s" : "f") : "0");
const accidentals: Record<number, string> = { [-2]: "ff", [-1]: "f", 0: "n", 1: "s", 2: "x" };
function keyAlters(fifths: number) {
  const order = fifths < 0 ? "BEADGCF" : "FCGDAEB";
  return (step: string) => (order.indexOf(step) < Math.abs(fifths) ? Math.sign(fifths) : 0);
}

function verses(lyrics: Note["lyrics"]) {
  return Object.entries(lyrics ?? {})
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([n, s]: [string, Syllable]) => {
      const wordpos = { single: undefined, begin: "i", middle: "m", end: "t" }[s.syllabic];
      const con = s.extend ? "u" : s.syllabic === "begin" || s.syllabic === "middle" ? "d" : undefined;
      return `<verse${attrs({ n })}><syl${attrs({ wordpos, con })}>${escape(s.text)}</syl></verse>`;
    })
    .join("");
}

const jumpText = (j: NonNullable<Measure["jump"]>) =>
  (j.to === "start" ? "D.C." : "D.S.") + (j.until === "fine" ? " al Fine" : j.until === "coda" ? " al Coda" : "");

export function toMei(score: Score): string {
  const keys = activeKeys(score);
  const times = activeTimes(score);
  const vocal = score.parts.filter((p) => p.role === "voice").length;
  const staffDef = (i: number) => {
    const part = score.parts[i];
    return `<staffDef${attrs({ n: i + 1, lines: 5 })}><label>${escape(part.name)}</label><clef${attrs(clefs[part.clef])}/></staffDef>`;
  };
  const groups = [
    vocal &&
      `<staffGrp${attrs({ symbol: "bracket", "bar.thru": "false" })}>${score.parts.map((p, i) => (p.role === "voice" ? staffDef(i) : "")).join("")}</staffGrp>`,
    vocal < score.parts.length &&
      `<staffGrp${attrs({ symbol: "brace", "bar.thru": "true" })}>${score.parts.map((p, i) => (p.role === "voice" ? "" : staffDef(i))).join("")}</staffGrp>`,
  ];
  // Staff numbers follow the part order; vocal parts come first in the import.
  const signature = (m: number) => {
    const x = score.measures[m];
    const key = x.key ?? (m ? undefined : keys[0]);
    const time = x.time ?? (m ? undefined : times[0]);
    return (
      (key ? `<keySig${attrs({ sig: keySig(key.fifths), mode: key.mode })}/>` : "") +
      (time ? `<meterSig${attrs({ count: time.beats, unit: time.unit })}/>` : "")
    );
  };
  const scoreDef = `<scoreDef>${signature(0)}<staffGrp>${groups.filter(Boolean).join("")}</staffGrp></scoreDef>`;

  // Notes per voice and written measure.
  const voices = score.parts.flatMap((part, staff) =>
    part.voices.map((voice, layer) => {
      const by = score.measures.map(() => [] as Note[]);
      for (const n of voice.notes) by[n.m]?.push(n);
      return { staff, layer, voice, by, tiedIn: false };
    }),
  );

  function layerXml(v: (typeof voices)[number], m: number) {
    const measure = score.measures[m];
    const notes = v.by[m];
    const id = meiId("l", v.voice.id + "-" + m);
    if (!notes.length) return v.layer ? "" : `<layer${attrs({ n: v.layer + 1, "xml:id": id })}><mRest/></layer>`;
    const alterOf = keyAlters(keys[m].fifths);
    const current = new Map<string, number>();
    const pitchAttrs = (p: Pitch, tiedIn: boolean) => {
      const where = p.step + p.octave;
      const before = current.get(where) ?? alterOf(p.step);
      current.set(where, p.alter);
      return {
        pname: p.step.toLowerCase(),
        oct: p.octave,
        accid: before !== p.alter && !tiedIn ? accidentals[p.alter] : undefined,
        "accid.ges": before === p.alter || tiedIn ? (p.alter ? accidentals[p.alter] : undefined) : undefined,
      };
    };
    const events: { ticks: number; note?: Note }[] = [];
    let cursor = 0;
    for (const n of notes) {
      if (n.offset > cursor) events.push({ ticks: n.offset - cursor });
      events.push({ ticks: n.duration, note: n });
      cursor = Math.max(cursor, n.offset + n.duration);
    }
    if (measure.length > cursor) events.push({ ticks: measure.length - cursor });

    const out: string[] = [];
    let group: { num: number; numbase: number; first: number; sum: number; items: string[] } | undefined;
    const close = () => {
      if (group)
        out.push(`<tuplet${attrs({ num: group.num, numbase: group.numbase })}>${group.items.join("")}</tuplet>`);
      group = undefined;
    };
    for (const e of events) {
      const t = plain(e.ticks) ? undefined : tuplet(e.ticks);
      const values = plain(e.ticks) ? [plain(e.ticks)!] : t ? [{ dur: t.dur, dots: t.dots }] : pieces(e.ticks);
      if (!t || (group && (group.num !== t.num || group.numbase !== t.numbase))) close();
      const target = t
        ? (group ??= { num: t.num, numbase: t.numbase, first: t.written, sum: 0, items: [] }).items
        : out;
      values.forEach((value, j) => {
        if (!e.note) return target.push(`<rest${attrs({ dur: value.dur, dots: value.dots })}/>`);
        const n = e.note;
        const tiedIn = j > 0 || v.tiedIn;
        const tiedOut = j < values.length - 1 || !!n.tie;
        const tie = tiedIn && tiedOut ? "m" : tiedIn ? "t" : tiedOut ? "i" : undefined;
        const words = j ? "" : verses(n.lyrics);
        const noteId = meiId("n", n.id) + (j ? "-" + j : "");
        const base = { dur: value.dur, dots: value.dots };
        if (n.pitches.length === 1)
          target.push(
            `<note${attrs({ "xml:id": noteId, ...base, ...pitchAttrs(n.pitches[0], tiedIn), tie })}>${words}</note>`,
          );
        else
          target.push(
            `<chord${attrs({ "xml:id": noteId, ...base, tie })}>${n.pitches.map((p) => `<note${attrs(pitchAttrs(p, tiedIn))}/>`).join("")}${words}</chord>`,
          );
      });
      if (e.note) v.tiedIn = !!e.note.tie;
      if (t && group) {
        group.sum += e.ticks;
        if (group.sum >= group.numbase * group.first) close();
      }
    }
    close();
    return `<layer${attrs({ n: v.layer + 1, "xml:id": id })}>${out.join("")}</layer>`;
  }

  // Tempo marks and form text, placed above the top staff.
  let bpm = score.bpm;
  const tempos = [...score.tempos].sort((a, b) => a.m - b.m || a.offset - b.offset);
  function controls(m: number) {
    const x = score.measures[m];
    const beat = (4 * TPQ) / times[m].unit;
    const end = x.length / beat + 1 - 0.001;
    const out: string[] = [];
    for (const t of tempos.filter((t) => t.m === m)) {
      const ramp = t.ramp ? (t.bpm < bpm ? "rit. " : t.bpm > bpm ? "accel. " : "") : "";
      out.push(
        `<tempo${attrs({ staff: 1, tstamp: t.offset / beat + 1, place: "above", mm: t.bpm, "mm.unit": 4 })}>${ramp}♩ = ${t.bpm}</tempo>`,
      );
      bpm = t.bpm;
    }
    const mark = (func: string, text: string, tstamp: number) =>
      out.push(`<repeatMark${attrs({ staff: 1, tstamp, place: "above", func })}>${escape(text)}</repeatMark>`);
    // Without text Verovio draws the segno and coda glyphs.
    if (x.segno) mark("segno", "", 1);
    if (x.coda) mark("coda", "", 1);
    if (x.toCoda) mark("coda", "To Coda", end);
    if (x.fine) mark("fine", "Fine", end);
    if (x.jump) mark(x.jump.to === "start" ? "daCapo" : "dalSegno", jumpText(x.jump), end);
    return out.join("");
  }

  const body: string[] = [];
  let ending: { key: string; items: string[] } | undefined;
  score.measures.forEach((x, m) => {
    const time = times[m];
    const full = (time.beats * 4 * TPQ) / time.unit;
    const right = x.repeatEnd
      ? "rptend"
      : m === score.measures.length - 1
        ? "end"
        : x.jump || x.fine
          ? "dbl"
          : undefined;
    const staves = score.parts
      .map(
        (_, s) =>
          `<staff${attrs({ n: s + 1 })}>${voices
            .filter((v) => v.staff === s)
            .map((v) => layerXml(v, m))
            .join("")}</staff>`,
      )
      .join("");
    const xml =
      (m && (x.time || x.key) ? `<scoreDef>${signature(m)}</scoreDef>` : "") +
      `<measure${attrs({ "xml:id": meiId("m", x.id), n: x.label || m + 1, left: x.repeatStart ? "rptstart" : undefined, right, metcon: x.length !== full ? "false" : undefined })}>${staves}${controls(m)}</measure>`;
    const key = x.ending?.join(",");
    if (ending && ending.key !== key) {
      body.push(
        `<ending${attrs({ n: ending.key.replace(/,/g, "-"), label: ending.key.replace(/,/g, ", ") + "." })}>${ending.items.join("")}</ending>`,
      );
      ending = undefined;
    }
    if (key) (ending ??= { key, items: [] }).items.push(xml);
    else body.push(xml);
  });
  if (ending)
    body.push(
      `<ending${attrs({ n: ending.key.replace(/,/g, "-"), label: ending.key.replace(/,/g, ", ") + "." })}>${ending.items.join("")}</ending>`,
    );

  const people = [
    score.composer && `<composer>${escape(score.composer)}</composer>`,
    score.lyricist && `<lyricist>${escape(score.lyricist)}</lyricist>`,
    score.arranger && `<arranger>${escape(score.arranger)}</arranger>`,
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0">
<meiHead><fileDesc><titleStmt><title>${escape(score.title)}</title>${people.filter(Boolean).join("")}</titleStmt><pubStmt/></fileDesc></meiHead>
<music><body><mdiv><score>${scoreDef}<section>${body.join("")}</section></score></mdiv></body></music>
</mei>
`;
}
