import { DOMParser, type Element } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import { fromDivisions, TPQ, type StaffMark, type Written, type Pitch, type Step } from "@utantill/core/score";

// Stage 1: a faithful reading of partwise MusicXML. Nothing is interpreted
// here except converting durations to ticks; every heuristic lives in
// interpret.ts.

export type RawLyric = {
  // The number attribute as written, e.g. "1" or "part1verse2".
  number: string;
  name?: string;
  text: string;
  syllabic?: string;
  extend: boolean;
};
export type RawClef = { sign: string; line?: number; octave: number };
export type RawTranspose = { chromatic: number; diatonic: number };
export type RawNote = {
  staff: number;
  voice: string;
  offset: number;
  duration: number;
  // A further pitch of the previous note.
  chord: boolean;
  written?: Written;
  rest: boolean;
  cue: boolean;
  pitch?: Pitch;
  tieStart: boolean;
  tieStop: boolean;
  slurs: { type: string; number: string }[];
  lyrics: RawLyric[];
  // Attributes in force: the clef of this staff and any transposition.
  clef?: RawClef;
  transpose?: RawTranspose;
};
export type RawBarline = {
  location: string;
  repeat?: { direction: "forward" | "backward"; times?: number };
  endings: { number: string; type: string }[];
};
export type RawDirection = {
  offset: number;
  staff: number;
  words: string[];
  segno: boolean;
  coda: boolean;
  // Attributes of <sound>, e.g. tempo, dacapo, dalsegno, fine, tocoda.
  sound: Record<string, string>;
  // Metronome mark in quarter notes per minute.
  metronome?: number;
};
export type RawMeasure = {
  label: string;
  implicit: boolean;
  // The furthest position reached, in ticks. 0 for an empty measure.
  length: number;
  time?: { beats: string; unit: string };
  key?: { fifths: number; mode: string };
  marks: (Omit<StaffMark, "m"> & { staff: number; voice?: string })[];
  unsupported: string[];
  notes: RawNote[];
  barlines: RawBarline[];
  directions: RawDirection[];
};
export type RawPart = {
  id: string;
  name: string;
  abbreviation: string;
  instruments: string[];
  // General MIDI programs of the part's instruments, 1-based.
  programs: number[];
  staves: number;
  measures: RawMeasure[];
};
export type RawScore = {
  file: string;
  title: string;
  movementTitle: string;
  composer: string;
  lyricist: string;
  arranger: string;
  software: string;
  parts: RawPart[];
  // Durations that divisions could not express exactly, snapped to the grid.
  inexact: number;
};

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const elements = (node: Element, name?: string) =>
  Array.from(node.childNodes).filter((n): n is Element => n.nodeType === 1 && (!name || n.localName === name));
const child = (node: Element | undefined, name: string) => (node ? elements(node, name)[0] : undefined);
const text = (node: Element | undefined, tag: string) =>
  node?.getElementsByTagName(tag).item(0)?.textContent?.trim() ?? "";
const own = (node: Element | undefined, tag: string) => child(node, tag)?.textContent?.trim() ?? "";

function writtenValue(item: Element): Written | undefined {
  const value: number | undefined = (
    {
      long: 16,
      breve: 8,
      whole: 4,
      half: 2,
      quarter: 1,
      eighth: 0.5,
      "16th": 0.25,
      "32nd": 0.125,
      "64th": 1 / 16,
      "128th": 1 / 32,
    } as Record<string, number>
  )[own(item, "type")];
  if (typeof value !== "number") return;
  const actual = Number(text(item, "actual-notes")),
    normal = Number(text(item, "normal-notes"));
  const mark = child(child(item, "notations"), "tuplet");
  const tuplet = mark?.getAttribute("type"),
    bracket = mark?.getAttribute("bracket");
  const dots = elements(item, "dot").length;
  const beams: string[] = [];
  for (const b of elements(item, "beam")) {
    const level = Number(b.getAttribute("number") || 1);
    if (Number.isInteger(level) && level >= 1 && level <= 8) {
      while (beams.length < level) beams.push("");
      beams[level - 1] = b.textContent?.trim() ?? "";
    }
  }
  return {
    value,
    ...(dots ? { dots } : {}),
    ...(actual && normal ? { actual, normal } : {}),
    ...(tuplet === "start" || tuplet === "stop" ? { tuplet } : {}),
    ...(bracket ? { bracket: bracket === "yes" } : {}),
    ...(beams.length ? { beams } : {}),
  };
}

export function xml(data: Uint8Array) {
  check(data.length <= 12 * 1024 * 1024, "MusicXML must be smaller than 12 MB.");
  const source = strFromU8(data);
  check(!/<!ENTITY/i.test(source), "Custom XML entities are unsupported.");
  const doc = new DOMParser({
    onError(level) {
      if (level !== "warning") throw Error("Invalid MusicXML.");
    },
  }).parseFromString(source, "application/xml");
  check(doc.documentElement, "Empty XML file.");
  return doc.documentElement;
}

export function unpack(data: Uint8Array) {
  let bytes = 0,
    files = 0;
  const entries = unzipSync(data, {
    filter: (f) => {
      if (f.name.endsWith("/") || /(^|\/)(__MACOSX|\.)/.test(f.name)) return false;
      bytes += f.originalSize;
      check(++files <= 80 && bytes <= 128 * 1024 * 1024, "Too many files or more than 128 MB unpacked.");
      return true;
    },
  });
  return Object.entries(entries);
}

function scoreRoot(file: string, bytes: Uint8Array) {
  if (!/\.mxl$/i.test(file)) return xml(bytes);
  const entries = unpack(bytes);
  const manifest = entries.find(([n]) => n === "META-INF/container.xml");
  const path = manifest && xml(manifest[1]).getElementsByTagName("rootfile").item(0)?.getAttribute("full-path");
  const body =
    entries.find(([n]) => n === path) ?? (manifest ? undefined : entries.find(([n]) => /\.(xml|musicxml)$/i.test(n)));
  check(body, "Missing score inside MXL.");
  return xml(body[1]);
}

// Positions that divisions cannot express exactly, such as Sibelius triplets
// in 256 divisions, snap to the nearest tuplet grid.
const grids = [48, 40, 56, 36, 60].map((g) => TPQ / g);
function snap(exact: number) {
  const whole = Math.round(exact);
  if (Math.abs(exact - whole) < 1e-6) return whole;
  return grids.map((g) => Math.round(exact / g) * g).sort((a, b) => Math.abs(a - exact) - Math.abs(b - exact))[0];
}

const MAX_MEASURES = 1000;
const MAX_ELEMENTS = 200000;

export function parse(file: string, bytes: Uint8Array): RawScore {
  const root = scoreRoot(file, bytes);
  check(root.localName === "score-partwise", "Export a partwise MusicXML score.");
  const creators = Array.from(root.getElementsByTagName("creator"));
  const creator = (type: string) => creators.find((n) => n.getAttribute("type") === type)?.textContent?.trim() ?? "";
  const scoreParts = new Map(
    Array.from(root.getElementsByTagName("score-part")).map((n) => [n.getAttribute("id") ?? "", n]),
  );
  const partElements = elements(root, "part");
  check(partElements.length > 0, "The score contains no parts.");
  let inexact = 0,
    count = 0;

  const parts = partElements.map((part, index): RawPart => {
    const id = part.getAttribute("id") || "P" + (index + 1);
    const info = scoreParts.get(id);
    const measures = elements(part, "measure");
    check(measures.length > 0 && measures.length <= MAX_MEASURES, `Expected between 1 and ${MAX_MEASURES} measures.`);
    let divisions = 1,
      staves = 1,
      transpose: RawTranspose | undefined;
    const clefs = new Map<number, RawClef>();
    const raw = measures.map((m, bar): RawMeasure => {
      const where = " in measure " + (bar + 1);
      let cursor = 0,
        end = 0,
        prior: RawNote | undefined;
      const measure: RawMeasure = {
        label: (m.getAttribute("number") ?? "").trim(),
        implicit: m.getAttribute("implicit") === "yes",
        length: 0,
        marks: [],
        unsupported: [],
        notes: [],
        barlines: [],
        directions: [],
      };
      const ticks = (value: number) => {
        if (fromDivisions(value, divisions) === undefined) inexact++;
        return (value * TPQ) / divisions;
      };
      function mark(
        staff: number,
        offset: number,
        kind: StaffMark["kind"],
        value: string,
        voice?: string,
        number?: string,
      ) {
        if (value)
          measure.marks.push({
            staff,
            offset: Math.max(0, offset),
            kind,
            value: value.slice(0, 160),
            voice,
            number: number?.slice(0, 16),
          });
      }
      for (const item of elements(m)) {
        check(++count <= MAX_ELEMENTS, "The score is too large.");
        const name = item.localName!;
        if (name === "attributes") {
          if (own(item, "divisions")) divisions = Number(own(item, "divisions"));
          check(divisions > 0 && Number.isFinite(divisions), "Invalid divisions" + where + ".");
          if (own(item, "staves")) staves = Math.max(1, Math.min(8, Number(own(item, "staves")) || 1));
          const time = child(item, "time");
          if (time && !measure.time) {
            check(!child(time, "senza-misura"), "Unmetered music is unsupported" + where + ".");
            const beats = elements(time, "beats").map((b) => b.textContent?.trim() ?? "");
            const units = elements(time, "beat-type").map((b) => b.textContent?.trim() ?? "");
            measure.time = { beats: beats.join("+"), unit: units.join("+") };
          }
          const key = child(item, "key");
          if (key && !measure.key && own(key, "fifths"))
            measure.key = { fifths: Number(own(key, "fifths")), mode: own(key, "mode") };
          for (const clef of elements(item, "clef"))
            clefs.set(Number(clef.getAttribute("number") ?? 1), {
              sign: own(clef, "sign"),
              line: own(clef, "line") ? Number(own(clef, "line")) : undefined,
              octave: Number(own(clef, "clef-octave-change") || 0),
            });
          const t = child(item, "transpose");
          if (t) {
            const octave = Number(own(t, "octave-change") || 0);
            const chromatic = Number(own(t, "chromatic") || 0) + 12 * octave;
            const diatonic =
              Number(own(t, "diatonic") || Math.round((Number(own(t, "chromatic") || 0) * 7) / 12)) + 7 * octave;
            transpose = chromatic || diatonic ? { chromatic, diatonic } : undefined;
          }
          continue;
        }
        if (name === "direction" || name === "sound") {
          const sound = name === "sound" ? item : child(item, "sound");
          const types = name === "direction" ? elements(item, "direction-type") : [];
          const of = (tag: string) => types.flatMap((t) => elements(t, tag));
          const metronome = of("metronome")[0];
          const perMinute = Number(own(metronome, "per-minute"));
          const unit = { whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25 }[own(metronome, "beat-unit")] ?? 1;
          const dotted = metronome && child(metronome, "beat-unit-dot") ? 1.5 : 1;
          const staff = Number(own(item, "staff") || 1);
          const offset = cursor + ticks(Number(own(item, "offset") || 0));
          for (const type of types)
            for (const d of elements(type)) {
              const tag = d.localName!;
              if (tag === "rehearsal" || tag === "words") mark(staff, offset, tag, d.textContent?.trim() ?? "");
              else if (tag === "wedge")
                mark(staff, offset, "wedge", d.getAttribute("type") ?? "", undefined, d.getAttribute("number") ?? "1");
              else if (tag === "dynamics")
                for (const dynamic of elements(d)) mark(staff, offset, "dynamic", dynamic.localName!);
              else if (!["metronome", "segno", "coda"].includes(tag)) measure.unsupported.push(tag);
            }
          measure.directions.push({
            offset: Math.max(0, cursor + (own(item, "offset") ? ticks(Number(own(item, "offset"))) : 0)),
            staff: Number(own(item, "staff") || 1),
            words: of("words")
              .map((w) => w.textContent?.trim() ?? "")
              .filter(Boolean),
            segno: of("segno").length > 0,
            coda: of("coda").length > 0,
            sound: Object.fromEntries(Array.from(sound?.attributes ?? []).map((a) => [a.name, a.value])),
            metronome: perMinute > 0 ? perMinute * unit * dotted : undefined,
          });
          continue;
        }
        if (name === "barline") {
          const repeat = child(item, "repeat");
          const direction = repeat?.getAttribute("direction");
          measure.barlines.push({
            location: item.getAttribute("location") ?? "right",
            repeat:
              direction === "forward" || direction === "backward"
                ? {
                    direction,
                    times: repeat!.getAttribute("times") ? Number(repeat!.getAttribute("times")) : undefined,
                  }
                : undefined,
            endings: elements(item, "ending").map((e) => ({
              number: e.getAttribute("number") ?? "",
              type: e.getAttribute("type") ?? "",
            })),
          });
          continue;
        }
        if (name !== "note" && name !== "forward" && name !== "backup") continue;
        if (child(item, "grace")) {
          const step = text(item, "step") as Step,
            octave = Number(text(item, "octave")),
            alter = Number(text(item, "alter") || 0);
          if (/^[A-G]$/.test(step) && Number.isInteger(alter) && Math.abs(alter) <= 2 && octave >= 0 && octave <= 8)
            measure.marks.push({
              kind: "grace",
              staff: Number(own(item, "staff") || 1),
              voice: own(item, "voice") || "1",
              offset: cursor,
              value: step,
              pitch: { step, octave, alter },
            });
          else measure.unsupported.push("grace");
          continue;
        }
        const chord = !!child(item, "chord");
        const value = Number(own(item, "duration"));
        check(Number.isFinite(value) && (value > 0 || (chord && value === 0)), "Invalid note duration" + where + ".");
        const length = ticks(value);
        const start = chord && prior ? prior.offset : cursor;
        if (!chord) cursor += name === "backup" ? -length : length;
        check(cursor >= -1e-6, "Invalid backup" + where + ".");
        end = Math.max(cursor, end);
        if (name !== "note") continue;
        const step = text(item, "step"),
          octave = text(item, "octave"),
          alter = Number(text(item, "alter") || 0);
        const rest = !!child(item, "rest") || !!child(item, "unpitched");
        if (!rest)
          check(
            /^[A-G]$/.test(step) && /^[0-8]$/.test(octave) && Number.isInteger(alter) && Math.abs(alter) <= 2,
            "Unsupported pitch" + where + ".",
          );
        const staff = Number(own(item, "staff") || 1);
        const ties = [...elements(item, "tie"), ...elements(item, "notations").flatMap((n) => elements(n, "tied"))];
        const note: RawNote = {
          staff,
          voice: own(item, "voice") || "1",
          offset: start,
          duration: chord && prior ? prior.duration : length,
          written: writtenValue(item),
          chord,
          rest,
          cue: !!child(item, "cue"),
          pitch: rest ? undefined : { step: step as Step, alter, octave: Number(octave) },
          tieStart: ties.some((t) => t.getAttribute("type") === "start"),
          tieStop: ties.some((t) => t.getAttribute("type") === "stop"),
          slurs: elements(item, "notations")
            .flatMap((n) => elements(n, "slur"))
            .map((s) => ({ type: s.getAttribute("type") ?? "", number: s.getAttribute("number") ?? "1" })),
          lyrics: elements(item, "lyric").map((l) => ({
            number: l.getAttribute("number") ?? "",
            name: l.getAttribute("name") ?? undefined,
            text: elements(l)
              .filter((e) => e.localName === "text" || e.localName === "elision")
              .map((e) => e.textContent || (e.localName === "elision" ? "‿" : ""))
              .join("")
              .trim(),
            syllabic: own(l, "syllabic") || undefined,
            extend: !!child(l, "extend"),
          })),
          clef: clefs.get(staff),
          transpose,
        };
        for (const notations of elements(item, "notations"))
          for (const n of elements(notations)) {
            const tag = n.localName!;
            if (tag === "articulations")
              for (const a of elements(n)) mark(staff, start, "articulation", a.localName!, note.voice);
            else if (tag === "fermata") mark(staff, start, "articulation", tag, note.voice);
            else if (tag === "slur")
              mark(staff, start, "slur", n.getAttribute("type") ?? "", note.voice, n.getAttribute("number") ?? "1");
            else if (tag === "dynamics")
              for (const d of elements(n)) mark(staff, start, "dynamic", d.localName!, note.voice);
            else if (!["tied", "tuplet"].includes(tag)) measure.unsupported.push(tag);
          }
        if (elements(child(item, "notations") ?? item, "tuplet").length > 1) measure.unsupported.push("nested tuplets");
        measure.notes.push(note);
        if (!chord) prior = note;
      }
      measure.length = end;
      return measure;
    });
    // Convert positions once a measure is read, so that rounding never
    // accumulates and notes stay contiguous.
    for (const m of raw) {
      for (const n of m.notes) {
        const start = snap(n.offset);
        n.duration = snap(n.offset + n.duration) - start;
        n.offset = start;
      }
      for (const mark of m.marks) mark.offset = snap(mark.offset);
      for (const d of m.directions) d.offset = snap(d.offset);
      m.length = snap(m.length);
    }
    return {
      id,
      name: own(info, "part-name"),
      abbreviation: own(info, "part-abbreviation"),
      instruments: Array.from(info?.getElementsByTagName("instrument-name") ?? []).map(
        (n) => n.textContent?.trim() ?? "",
      ),
      programs: Array.from(info?.getElementsByTagName("midi-program") ?? []).map((n) => Number(n.textContent)),
      staves,
      measures: raw,
    };
  });

  return {
    file,
    title: text(root, "work-title"),
    movementTitle: text(root, "movement-title"),
    composer: creator("composer"),
    lyricist: creator("lyricist") || creator("poet"),
    arranger: creator("arranger"),
    software: Array.from(root.getElementsByTagName("software"))
      .map((s) => s.textContent ?? "")
      .join(" "),
    parts,
    inexact,
  };
}
