import type { Decision, ImportOverrides } from "@utantill/core/api";
import {
  lineOf,
  measureTicks,
  midiOf,
  playOrder,
  SCHEMA_VERSION,
  steps,
  syllableWord,
  type Clef,
  type Measure,
  type Note,
  type Part,
  type Pitch,
  type Score,
  type Syllable,
  type TempoMark,
} from "@utantill/core/score";
import { check, type RawClef, type RawNote, type RawPart, type RawScore } from "./parse";

// Stage 2: turn the faithful reading into a written score. Every heuristic is
// a named rule that records a Decision; rules that offer options honor
// overrides[decision.key].

type LNote = {
  m: number;
  offset: number;
  duration: number;
  written?: Note["written"];
  pitches: Pitch[];
  midi: number;
  // A tie from the previous note of the same pitch ends here.
  tied: number[];
  tieStop: boolean;
  // The first syllable as printed, for matching divisi to its host.
  word: string;
  lyrics: { number: number; syllable: Syllable }[];
  // Held under a slur that started on the voice's own syllable.
  held: boolean;
  clef?: RawClef;
};
type Line = { key: string; part: number; staff: number; staffKey: string; name: string; notes: LNote[] };
// A vocal voice as it will be stored: notes plus the verse syllables decided for them.
type VNote = LNote & { joinable: boolean; own: Map<number, Syllable>; sung: Map<number, Syllable> };
type VVoice = { notes: VNote[]; primary: boolean };

const SATB = ["Soprano", "Alto", "Tenor", "Bass"] as const;
const families = [
  ["soprano", "sopran", "s"],
  ["alto", "alt", "a"],
  ["tenor", "t"],
  ["bass", "bas", "basso", "b"],
];
const family = (name: string) =>
  families.findIndex((names) => new RegExp(`(?:^|[^\\p{L}])(?:${names.join("|")})(?:$|[^\\p{L}])`, "iu").test(name));
const instrumental =
  /piano|pno|klaver|flygel|organ|orgel|keyboard|harmonium|cembalo|harpsichord|harp|harpa|guitar|gitarr|violin|fiol|viola|cello|contrabass|double bass|kontrabas|flute|flöjt|oboe|clarinet|klarinett|bassoon|fagott|horn|trumpet|trombone|tuba|timpani|percussion|drum|trumm|strings|stråk|synth|accordion|dragspel|celesta|glockenspiel|marimba|vibraphone|recorder|blockflöjt|ukulele|mandolin|banjo|saxophone/i;
// A printed verse label such as "2. Du", "mf 2. Du" or "(mf) 2. Du" is not
// sung, whichever lyric line it is on. Neither is a footnote mark such as "*".
const verseLabel = /^(?:\(?(?:p{1,4}|mp|mf|f{1,4}|sfz?|fp|rfz?)\)?\s+)?\d{1,2}\.\s+/;
const footnote = /\*+\)?/g;

const clefOf = (c: RawClef | undefined): Clef | undefined =>
  !c ? undefined : c.sign === "F" ? "bass" : c.sign === "G" ? (c.octave === -1 ? "treble8" : "treble") : undefined;

function transposed(p: Pitch, chromatic: number, diatonic: number): Pitch {
  const line = lineOf(p) + diatonic;
  const step = steps[((line % 7) + 7) % 7];
  const octave = Math.floor(line / 7);
  const alter = midiOf(p) + chromatic - midiOf({ step, alter: 0, octave });
  check(
    Math.abs(alter) <= 2 && octave >= 0 && octave <= 8,
    "Cannot transpose to concert pitch. Export parts in concert pitch.",
  );
  return { step, alter, octave };
}

export function interpret(raw: RawScore, overrides: ImportOverrides = {}): { score: Score; decisions: Decision[] } {
  const decisions: Decision[] = [];
  const decide = (d: Decision & { value: string }): string => {
    const wanted = overrides[d.key];
    const value = wanted !== undefined && d.options?.some((o) => o.value === wanted) ? wanted : d.value;
    decisions.push({
      ...d,
      value,
      ...(value !== d.value ? { detail: [d.detail, "Overridden."].filter(Boolean).join(" ") } : {}),
    });
    return value;
  };
  const note = (d: Omit<Decision, "severity"> & { severity?: Decision["severity"] }) =>
    void decisions.push({ severity: "info", ...d });
  const sibelius = /sibelius/i.test(raw.software);
  const parts = raw.parts;
  const count = parts[0].measures.length;
  check(
    parts.every((p) => p.measures.length === count),
    "The parts have different measure counts.",
  );
  const label = (m: number) => parts[0].measures[m].label || String(m + 1);

  const warnings = new Set<string>();
  function warn(part: RawPart, m: number, reason: string) {
    const key = `notation:${part.id}:${m}:${reason}`;
    if (warnings.has(key)) return;
    warnings.add(key);
    note({
      key,
      rule: "notation",
      severity: "warning",
      measures: [m, m],
      summary: `${part.name || part.id}, measure ${label(m)}: check unsupported or ambiguous notation (${reason}).`,
    });
  }
  for (const part of parts)
    part.measures.forEach((m, i) => {
      if (m.unsupported.length) warn(part, i, [...new Set(m.unsupported)].join(", "));
    });
  // Time signatures may be printed in one part only.
  const times = new Map<number, { beats: number; unit: number }>();
  for (const part of parts)
    part.measures.forEach((m, i) => {
      if (!m.time) return;
      const groups = m.time.beats.split("+").map(Number);
      const beats = groups.reduce((a, b) => a + b, 0),
        units = m.time.unit.split("+").map(Number),
        unit = units[0];
      check(
        groups.every((g) => Number.isInteger(g) && g > 0) &&
          units.every((u) => u === unit) &&
          beats >= 1 &&
          beats <= 32 &&
          [1, 2, 4, 8, 16].includes(unit),
        "Unsupported time signature in measure " + (i + 1),
      );
      const prev = times.get(i);
      check(!prev || (prev.beats === beats && prev.unit === unit), "Conflicting time signatures in measure " + (i + 1));
      if (!prev || groups.length > 1) times.set(i, { beats, unit, ...(groups.length > 1 ? { groups } : {}) });
    });
  let activeTime = times.get(0) ?? { beats: 4, unit: 4 };
  const writtenTimes = parts[0].measures.map((_, i) => (activeTime = times.get(i) ?? activeTime));
  // A measure lasts as long as its notes, so pickups and irregular bars keep
  // their written length.
  const lengths = parts[0].measures.map((_, i) => {
    let length: number | undefined;
    for (const part of parts) {
      const own = part.measures[i].length || measureTicks(writtenTimes[i]);
      check(length === undefined || length === own, "Parts are out of sync at measure " + (i + 1));
      length = own;
    }
    return length!;
  });
  if (raw.inexact)
    note({
      key: "durations",
      rule: "snap-durations",
      summary: `${raw.inexact} durations were not exact in the file's divisions and were rounded to the nearest tuplet.`,
    });
  if (lengths.some((l, i) => i > 0 && i < count - 1 && l !== measureTicks(writtenTimes[i]))) {
    const odd = lengths
      .map((l, i) => (l !== measureTicks(writtenTimes[i]) ? i : -1))
      .filter((i) => i > 0 && i < count - 1);
    note({
      key: "irregular-measures",
      rule: "measure-length",
      severity: "warning",
      measures: [odd[0], odd.at(-1)!],
      summary: `${odd.length} measures are shorter or longer than their time signature: ${odd.slice(0, 8).map(label).join(", ")}${odd.length > 8 ? "…" : ""}.`,
      detail: "Each measure keeps the length of its notes. Check for corrupted measures in the source.",
    });
  }

  // Part roles. Instruments and wordless grand staves accompany the choir.
  // Sibelius names parts after their ids ("P1") or a space; use the instrument then.
  const realName = (p: RawPart) =>
    ([p.name, ...p.instruments].map((n) => n.trim()).find((n) => n && !/^P\d+$/.test(n)) ?? "").slice(0, 40);
  const displayName = (p: RawPart, i: number) => realName(p) || "Voice " + (i + 1);
  const hasLyrics = (p: RawPart) => p.measures.some((m) => m.notes.some((n) => n.lyrics.some((l) => l.text)));
  const sungParts = parts.filter(hasLyrics).length;
  const roles = parts.map((p, i) => {
    const name = displayName(p, i);
    const instrument = [p.name, ...p.instruments].find((n) => instrumental.test(n));
    const grand = p.staves > 1 && !hasLyrics(p) && sungParts > 0;
    const accompaniment = !!instrument || grand;
    return decide({
      key: "role:" + p.id,
      rule: "part-role",
      summary: accompaniment
        ? `${name} is accompaniment${instrument ? ` (${instrument})` : " (a grand staff without lyrics)"}. It plays along but is not a vocal line.`
        : `${name} is a vocal part.`,
      severity: accompaniment ? "warning" : "info",
      options: [
        { value: "voice", label: "Vocal part" },
        { value: "accompaniment", label: "Accompaniment" },
      ],
      value: accompaniment ? "accompaniment" : "voice",
    }) as "voice" | "accompaniment";
  });
  const vocalParts = parts.map((_, i) => i).filter((i) => roles[i] === "voice");
  check(vocalParts.length, "Every part looks like accompaniment. Mark at least one part as vocal.");

  // Read each staff and voice of a part into a line, in concert pitch.
  const transposeNoted = new Set<string>();
  let labels = 0,
    chordPitches = 0;
  const verseNumbers = parts[0].measures.map(() => new Set<number>());
  const stacks = new Map<string, Set<number>>();
  function readLines(index: number, vocal: boolean): Line[] {
    const part = parts[index];
    const lines = new Map<string, Line>();
    const slurs = new Map<string, Set<string>>();
    part.measures.forEach((m, bar) => {
      let prior: LNote | undefined;
      for (const n of m.notes) {
        if (n.rest || n.cue || !n.pitch) continue;
        const p = pitchOf(part, n);
        if (n.chord) {
          if (prior && prior.pitches.length < 8) {
            if (n.tieStart) prior.tied.push(prior.pitches.length);
            prior.pitches.push(p);
            chordPitches++;
          }
          continue;
        }
        const key = n.staff + ":" + n.voice;
        if (!lines.has(key))
          lines.set(key, {
            key: `${part.id}:${key}`,
            part: index,
            staff: n.staff,
            staffKey: index + ":" + n.staff,
            name: "",
            notes: [],
          });
        const line = lines.get(key)!;
        const lyrics: LNote["lyrics"] = [];
        if (vocal)
          n.lyrics.forEach((l, i) => {
            const digits = /(\d+)\D*$/.exec(l.number);
            const number = digits && +digits[1] > 0 ? +digits[1] : i + 1;
            const text = l.text.replace(verseLabel, "").replace(footnote, "").trim();
            if (text !== l.text.trim()) labels++;
            if ((!text && !l.extend) || lyrics.some((x) => x.number === number)) return;
            const syllabic = (
              ["single", "begin", "middle", "end"].includes(l.syllabic ?? "") ? l.syllabic : "single"
            ) as Syllable["syllabic"];
            lyrics.push({
              number,
              syllable: { text: text.slice(0, 80), syllabic, ...(l.extend ? { extend: true } : {}) },
            });
            if (!text) return;
            verseNumbers[bar].add(number);
            const at = [index, n.staff, bar, n.offset].join(":");
            stacks.set(at, (stacks.get(at) ?? new Set()).add(number));
          });
        const open = slurs.get(key) ?? new Set<string>();
        const held = !lyrics.length && open.size > 0;
        // A new syllable ends the melisma, even when a slur's stop is missing.
        // Only a slur from the voice's own syllable marks a melisma; in a voice
        // that borrows its words a slur is often phrasing. Extenders are kept
        // on the syllable but do not count: exports rarely say where they end.
        if (lyrics.length) open.clear();
        for (const slur of n.slurs) {
          if (slur.type === "start" && lyrics.length) open.add(slur.number);
          else if (slur.type === "stop") open.delete(slur.number);
        }
        slurs.set(key, open);
        const prev = line.notes.at(-1);
        const midi = midiOf(p);
        const lnote: LNote = {
          m: bar,
          offset: n.offset,
          duration: n.duration,
          written: n.written,
          pitches: [p],
          midi,
          tied: n.tieStart ? [0] : [],
          tieStop: !!prev && prev.midi === midi && n.tieStop,
          word: lyrics[0] ? syllableWord(lyrics[0].syllable) : "",
          lyrics,
          held,
          clef: n.clef,
        };
        line.notes.push(lnote);
        prior = lnote;
      }
    });
    return [...lines.values()].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  }
  function pitchOf(part: RawPart, n: RawNote): Pitch {
    const t = n.transpose;
    if (!t) return n.pitch!;
    if (t.chromatic % 12 === 0)
      return octaves[parts.indexOf(part)] === "written" ? n.pitch! : transposed(n.pitch!, t.chromatic, t.diatonic);
    if (!transposeNoted.has(part.id)) {
      transposeNoted.add(part.id);
      note({
        key: "transpose:" + part.id,
        rule: "concert-pitch",
        severity: "warning",
        summary: `${displayName(part, parts.indexOf(part))} is written for a transposing instrument and was converted to concert pitch.`,
        detail: "Export parts in concert pitch to avoid this.",
      });
    }
    return transposed(n.pitch!, t.chromatic, t.diatonic);
  }
  // Octave transpositions, as for an octave-treble tenor clef. Sibelius
  // already writes the sounding octave for these; a reader that applies the
  // transposition again (MuseScore opening a Sibelius export) leaves a tenor
  // line implausibly low.
  const octaves = parts.map((part, i) => {
    const notes = part.measures
      .flatMap((m) => m.notes)
      .filter((n) => n.pitch && n.transpose?.chromatic && n.transpose.chromatic % 12 === 0);
    if (!notes.length || roles[i] !== "voice") return "transpose";
    const quirk = sibelius && notes.every((n) => n.transpose!.chromatic === -12 && n.clef?.octave === -1);
    const mean = notes.reduce((sum, n) => sum + midiOf(n.pitch!) + n.transpose!.chromatic, 0) / notes.length;
    const low = !quirk && notes.some((n) => n.clef?.octave === -1) && mean < 50;
    const name = displayName(part, i);
    return decide({
      key: "octave:" + part.id,
      rule: "octave-transposition",
      summary: quirk
        ? `${name}: Sibelius already wrote the sounding octave for the octave-treble clef; the octave transposition was ignored.`
        : low
          ? `${name} would sing implausibly low with its octave transposition, so the written pitches were taken as sounding.`
          : `${name} is written an octave from where it sounds; the transposition was applied.`,
      severity: low ? "warning" : "info",
      options: [
        { value: "written", label: "Written pitches are sounding" },
        { value: "transpose", label: "Apply the octave transposition" },
      ],
      value: quirk || low ? "written" : "transpose",
    });
  });

  const lines = vocalParts.flatMap((i) => readLines(i, true).map((l) => ({ ...l, name: displayName(parts[i], i) })));
  check(lines.length, "No pitched notes found in the vocal parts.");

  // Divisi: a short line sharing a staff with a longer one. Notes aligned
  // with the host become chord pitches; independent rhythm becomes an extra
  // voice of the host part. A separate solo staff is never merged.
  const bars = (l: Line) => new Set(l.notes.map((n) => n.m)).size;
  const limit = Math.max(1, Math.floor(count / 10));
  const main = new Set(lines.filter((l) => bars(l) > limit));
  const mainStaves = new Set([...main].map((l) => l.staffKey));
  const candidates = lines.length > 4 ? lines.filter((l) => !main.has(l) && mainStaves.has(l.staffKey)) : [];
  const hostsOf = (merging: Set<Line>) => lines.filter((l) => !merging.has(l));
  const byBar = (hosts: Line[]) => {
    const map = parts[0].measures.map(() => [] as { host: Line; n: LNote }[]);
    for (const host of hosts) for (const n of host.notes) map[n.m].push({ host, n });
    return map;
  };
  const overlapping = (index: ReturnType<typeof byBar>, line: Line, note: LNote) =>
    index[note.m].filter(
      ({ host, n }) =>
        host.staffKey === line.staffKey &&
        n.offset < note.offset + note.duration &&
        note.offset < n.offset + n.duration,
    );
  const preliminary = byBar(hostsOf(new Set(candidates)));
  const independent = (line: Line) =>
    line.notes.some((x) => {
      const matches = overlapping(preliminary, line, x);
      return !matches.length || (x.word && !matches.some((m) => m.n.word === x.word));
    });
  const defaultMerge = candidates.length > 0 && lines.length - candidates.length === 4 && !candidates.some(independent);
  const merging = new Set(
    candidates.filter((line) => {
      const span = [Math.min(...line.notes.map((n) => n.m)), Math.max(...line.notes.map((n) => n.m))] as [
        number,
        number,
      ];
      const why = independent(line)
        ? "it has notes or words of its own"
        : lines.length - candidates.length !== 4
          ? "the score does not reduce to four lines"
          : "";
      return (
        decide({
          key: "divisi:" + line.key,
          rule: "divisi",
          summary: defaultMerge
            ? `${line.name} voice ${line.key.split(":")[2]} sings in only ${bars(line)} measures and was merged into the line it splits from.`
            : `${line.name} voice ${line.key.split(":")[2]} sings in only ${bars(line)} measures but was kept as a separate line because ${why}.`,
          detail: "Aligned notes become chord pitches; others become a divisi voice of the host.",
          measures: span,
          severity: "info",
          options: [
            { value: "merge", label: "Divisi of the main line" },
            { value: "line", label: "Separate vocal line" },
          ],
          value: defaultMerge ? "merge" : "line",
        }) === "merge"
      );
    }),
  );
  const primary = hostsOf(merging);
  const splits = new Map<Line, Line[]>();
  let alignedPitches = 0;
  if (merging.size) {
    const index = byBar(primary);
    for (const line of candidates.filter((l) => merging.has(l))) {
      const groups = new Map<Line, LNote[]>();
      for (const x of line.notes) {
        const matches = overlapping(index, line, x);
        const aligned = matches.filter(({ n }) => n.offset === x.offset && n.duration === x.duration);
        const pool = aligned.length ? aligned : matches;
        if (!pool.length) {
          // Only possible when overridden: keep the note on the first host of the staff.
          const host = primary.find((p) => p.staffKey === line.staffKey) ?? primary[0];
          groups.set(host, [...(groups.get(host) ?? []), x]);
          continue;
        }
        const [{ host, n }] = [...pool].sort((a, b) => Math.abs(a.n.midi - x.midi) - Math.abs(b.n.midi - x.midi));
        if (aligned.length) {
          n.tied.push(...x.tied.map((k) => k + n.pitches.length).filter((k) => k < 8));
          n.pitches.push(...x.pitches.slice(0, 8 - n.pitches.length));
          alignedPitches++;
        } else groups.set(host, [...(groups.get(host) ?? []), x]);
      }
      for (const [host, notes] of groups) splits.set(host, [...(splits.get(host) ?? []), { ...line, notes }]);
    }
  }
  check(
    primary.length >= 1 && primary.length <= 16,
    `Found ${primary.length} pitched voices. Export between 1 and 16 vocal lines.`,
  );

  // Voicing and names.
  const vocalNames = vocalParts.map((i) => [parts[i].name, ...parts[i].instruments].join(" "));
  const ttbb =
    vocalParts.length === 2 && /tenor/i.test(vocalNames[0]) && /\bbas/i.test(vocalNames[1]) && primary.length === 4;
  const indexes = primary.map((l) => family(l.name));
  const named = primary.length === 4 && indexes.every((n) => n >= 0) && new Set(indexes).size === 4;
  const distinct =
    new Set(primary.map((l) => l.name)).size === primary.length && primary.every((l) => realName(parts[l.part]));
  const voicing =
    primary.length !== 4
      ? "parts"
      : decide({
          key: "voicing",
          rule: "voicing",
          summary: ttbb
            ? "Tenor and bass staves with two voices each: TTBB."
            : named
              ? "SATB parts matched by name."
              : distinct
                ? "Four vocal lines named after their parts."
                : "Four vocal lines assigned Soprano, Alto, Tenor and Bass in score order.",
          severity: ttbb || named || distinct ? "info" : "warning",
          options: [
            { value: "satb", label: "Soprano, Alto, Tenor, Bass" },
            { value: "ttbb", label: "Tenor 1, Tenor 2, Bass 1, Bass 2" },
            { value: "parts", label: "Part names" },
          ],
          value: ttbb ? "ttbb" : named || !distinct ? "satb" : "parts",
        });
  const ordered = voicing === "satb" && named ? SATB.map((_, i) => primary[indexes.indexOf(i)]) : primary;
  const perPart = new Map<number, number>();
  for (const l of ordered) perPart.set(l.part * 100 + l.staff, (perPart.get(l.part * 100 + l.staff) ?? 0) + 1);
  const seen = new Map<number, number>();
  const used = new Set<string>();
  const names = ordered.map((l, i) => {
    if (voicing === "satb") return SATB[i];
    if (voicing === "ttbb") return ["Tenor 1", "Tenor 2", "Bass 1", "Bass 2"][i];
    const k = l.part * 100 + l.staff;
    seen.set(k, (seen.get(k) ?? 0) + 1);
    let name = perPart.get(k)! > 1 ? `${l.name} ${seen.get(k)}` : l.name;
    for (let j = 2; used.has(name); j++) name = `${l.name} ${j}`;
    used.add(name);
    return name;
  });
  const clefs = ordered.map((l, i): Clef => {
    const source = clefOf(l.notes.find((n) => n.clef)?.clef);
    if (source) return source;
    const f = voicing === "satb" ? i : voicing === "ttbb" ? (i < 2 ? 2 : 3) : family(l.name);
    if (f >= 0) return f === 3 ? "bass" : f === 2 ? "treble8" : "treble";
    const mean = l.notes.reduce((sum, n) => sum + n.midi, 0) / Math.max(1, l.notes.length);
    return mean < 52 ? "bass" : mean < 60 ? "treble8" : "treble";
  });

  // Form: repeats, voltas and jumps, read from the first part's barlines and
  // every part's directions.
  const barlines = parts[0].measures.map((m) => m.barlines);
  const endings: (number[] | undefined)[] = [];
  let open: number[] | undefined;
  for (let i = 0; i < count; i++) {
    const marks = barlines[i].flatMap((b) => b.endings);
    // Some exports start the next ending on the same measure; the first one counts.
    const start = marks.find((e) => e.type === "start");
    if (
      marks.filter((e) => e.type === "start").length > 1 ||
      (start && (!/^[1-8](?:,\s*[1-8])*$/.test(start.number) || open))
    )
      warn(parts[0], i, "ending");
    if (start)
      open = start.number
        .match(/\d+/g)
        ?.map(Number)
        .filter((n) => n >= 1 && n <= 8);
    endings.push(open?.length ? open : undefined);
    // An ending closes at its stop mark, or else at its backward repeat.
    if (marks.some((e) => e.type !== "start") || barlines[i].some((b) => b.repeat?.direction === "backward"))
      open = undefined;
  }
  const measures: Measure[] = parts[0].measures.map((m, i) => ({
    id: "m" + (i + 1),
    label: (m.label || String(i + 1)).slice(0, 16),
    length: lengths[i],
  }));
  let sectionStart = 0,
    insideRepeat = false;
  for (let i = 0; i < count; i++) {
    const repeats = barlines[i].flatMap((b) => (b.repeat ? [b.repeat] : []));
    if (repeats.some((r) => r.direction === "forward")) {
      if (insideRepeat) warn(parts[0], i, "nested repeat");
      insideRepeat = true;
      measures[i].repeatStart = true;
      sectionStart = i;
    }
    if (endings[i]) measures[i].ending = endings[i];
    const back = repeats.find((r) => r.direction === "backward");
    if (!back) continue;
    // A section without a repeat count plays once per number its endings use.
    let last = i;
    while (endings[last + 1]) last++;
    const times = back.times ?? Math.max(2, ...endings.slice(sectionStart, last + 1).flatMap((e) => e ?? []));
    check(Number.isInteger(times) && times >= 2 && times <= 8, "Unsupported repeat count in measure " + (i + 1));
    insideRepeat = false;
    measures[i].repeatEnd = times;
    sectionStart = i + 1;
  }
  readJumps(measures);

  // Signatures where they are printed.
  let lastKey = "";
  measures.forEach((m, i) => {
    if (times.has(i) || i === 0) m.time = writtenTimes[i] as Measure["time"];
    const keyed = parts.find((p) => p.measures[i].key)?.measures[i].key;
    const fifths = keyed?.fifths;
    const key =
      keyed && Number.isInteger(fifths) && Math.abs(fifths!) <= 7
        ? { fifths: fifths!, mode: keyed.mode === "minor" ? ("minor" as const) : ("major" as const) }
        : undefined;
    if (key || i === 0) {
      const k = key ?? { fifths: 0, mode: "major" as const };
      if (JSON.stringify(k) !== lastKey || i === 0) m.key = k;
      lastKey = JSON.stringify(k);
    }
  });

  function readJumps(measures: Measure[]) {
    type Mark = {
      part: RawPart;
      m: number;
      words: string;
      sound: Record<string, string>;
      segno: boolean;
      coda: boolean;
    };
    const marks: Mark[] = [];
    parts.forEach((p) =>
      p.measures.forEach((m, i) => {
        for (const d of m.directions) {
          const words = d.words.join(" ");
          const sound = Object.fromEntries(
            Object.entries(d.sound).filter(([k]) =>
              ["dacapo", "dalsegno", "fine", "tocoda", "coda", "segno"].includes(k),
            ),
          );
          if (words || Object.keys(sound).length || d.segno || d.coda)
            marks.push({ part: p, m: i, words, sound, segno: d.segno, coda: d.coda });
        }
      }),
    );
    const at = (m: number) => marks.filter((x) => x.m === m);
    const dc = /^\s*(?:d\.?\s*c\.?|da\s+capo)(?:\s|$|\b)/i,
      ds = /^\s*(?:d\.?\s*s\.?|dal\s+segno)(?:\s|$|\b)/i;
    const jumps = new Map<number, "start" | "segno">();
    for (const x of marks) {
      if (x.sound.dacapo === "yes" || dc.test(x.words)) jumps.set(x.m, "start");
      else if (x.sound.dalsegno !== undefined || ds.test(x.words)) jumps.set(x.m, "segno");
      if (x.segno || x.sound.segno !== undefined) measures[x.m].segno = true;
      if (x.sound.fine !== undefined || /^fine\.?$/i.test(x.words.trim())) measures[x.m].fine = true;
    }
    for (const x of marks)
      if (
        (jumps.size > 1 && jumps.has(x.m)) ||
        (!jumps.has(x.m) && /\b(?:jump|dal segno|da capo|d\.\s*[sc]\.)/i.test(x.words)) ||
        (x.sound.tocoda && !marks.some((y) => y.coda || y.sound.coda))
      )
        warn(x.part, x.m, "jump");
    const firstJump = Math.min(...jumps.keys());
    for (const x of marks) {
      if (/^(?:to|al)\s+coda\.?$/i.test(x.words.trim()) || x.sound.tocoda !== undefined) measures[x.m].toCoda = true;
      else if (/^coda\.?$/i.test(x.words.trim())) measures[x.m].coda = true;
      // A bare coda sign before the jump is where to leave; after it, the coda.
      else if (x.coda || x.sound.coda !== undefined) measures[x.m][x.m < firstJump ? "toCoda" : "coda"] = true;
    }
    for (const [m, to] of [...jumps].sort(([a], [b]) => a - b)) {
      const text = at(m)
        .map((x) => x.words)
        .join(" ");
      const until = /coda/i.test(text)
        ? "coda"
        : /fine/i.test(text)
          ? "fine"
          : measures.some((x, i) => i < m && x.toCoda)
            ? "coda"
            : measures.some((x, i) => i <= m && x.fine)
              ? "fine"
              : "end";
      const name =
        (to === "start" ? "D.C." : "D.S.") + (until === "end" ? "" : until === "fine" ? " al Fine" : " al Coda");
      const value = decide({
        key: "jump:" + measures[m].id,
        rule: "jump",
        summary: `${name} at the end of bar ${label(m)}.`,
        measures: [m, m],
        severity:
          (until === "coda" && !measures.some((x) => x.coda)) || (to === "segno" && !measures.some((x) => x.segno))
            ? "warning"
            : "info",
        options: [
          { value: `${to}-${until}`, label: name },
          ...(["fine", "coda", "end"] as const)
            .filter((u) => u !== until)
            .map((u) => ({
              value: `${to}-${u}`,
              label: (to === "start" ? "D.C." : "D.S.") + (u === "end" ? "" : u === "fine" ? " al Fine" : " al Coda"),
            })),
          { value: "off", label: "Ignore" },
        ],
        value: `${to}-${until}`,
      });
      if (value === "off") continue;
      const [target, end] = value.split("-") as ["start" | "segno", "end" | "fine" | "coda"];
      if (target === "segno" && !measures.some((x) => x.segno)) continue;
      if (end === "coda" && !measures.some((x) => x.coda)) continue;
      measures[m].jump = { to: target, until: end };
    }
    for (const m of measures) {
      // Marks only matter once a jump is taken; drop dangling ones.
      if (m.toCoda && !measures.some((x) => x.coda)) delete m.toCoda;
    }
  }

  // Verses. A lyric line is a further verse when it is printed under the
  // first verse and spans at least half as many measures. Other lines, such
  // as Sibelius chorus or above-staff text or words for another voice,
  // extend the first.
  const coverage = (v: number) => verseNumbers.filter((set) => set.has(v)).length;
  const stacked = new Map<number, [number, number]>();
  for (const set of stacks.values())
    for (const v of set) {
      const [under, all] = stacked.get(v) ?? [0, 0];
      stacked.set(v, [under + Number(set.has(1)), all + 1]);
    }
  const verseLines = [1];
  for (const [v, [under, all]] of [...stacked].filter(([v]) => v > 1).sort(([a], [b]) => a - b)) {
    const verse = under >= all * 0.8 && coverage(v) * 2 >= coverage(1);
    const value = decide({
      key: "verse-line:" + v,
      rule: "verse-line",
      summary: verse
        ? `Lyric line ${v} stands under verse 1 and is a separate verse.`
        : `Lyric line ${v} continues verse 1 (${under < all * 0.8 ? "it is not printed under verse 1" : "it is much shorter than verse 1"}).`,
      severity: "info",
      options: [
        { value: "verse", label: "Separate verse" },
        { value: "extend", label: "Part of verse 1" },
      ],
      value: verse ? "verse" : "extend",
    });
    if (value === "verse") verseLines.push(v);
  }
  check(verseLines.length <= 8, "Found more than 8 verses. Remove extra lyric lines.");
  const verseOf = (number: number) => verseLines.indexOf(number) + 1 || 1;
  const sungIn = verseNumbers.map((set) => new Set([...set].map(verseOf)));
  if (labels)
    note({
      key: "verse-labels",
      rule: "verse-labels",
      summary: `Removed ${labels} printed verse numbers or footnote marks from the lyrics.`,
    });

  // Stacked verses without repeat marks mean the whole song is sung once per verse.
  const draft = { measures, throughs: 1 } as Score;
  const reached = new Map<number, number>();
  for (const p of playOrder(draft)) reached.set(p.m, Math.max(p.pass, reached.get(p.m) ?? 0));
  const needed = Math.max(
    1,
    ...sungIn.map((set, i) => (set.size ? Math.ceil(Math.max(...set) / (reached.get(i) ?? 1)) : 1)),
  );
  check(needed <= 8, "Found more than 8 verses for one passage. Remove extra lyric lines.");
  const throughs =
    needed === 1
      ? 1
      : Number(
          decide({
            key: "throughs",
            rule: "stacked-verses",
            summary: `${verseLines.length} verses are printed stacked without enough repeats, so the song is sung through ${needed} times.`,
            severity: "info",
            options: [
              { value: String(needed), label: `Sing through ${needed} times` },
              { value: "1", label: "Sing through once" },
            ],
            value: String(needed),
          }),
        );
  if (verseLines.length > 1 && throughs === 1 && needed === 1)
    note({
      key: "verses",
      rule: "verses",
      summary: `${verseLines.length} verses, sung on successive passes through the repeats.`,
    });

  // Vocal voices: each primary line is a part; its splits are further voices.
  const vvoice = (notes: LNote[], primary: boolean): VVoice => {
    const out: VNote[] = [];
    for (const n of [...notes].sort((a, b) => a.m - b.m || a.offset - b.offset)) {
      const prev = out.at(-1);
      check(
        !prev || prev.m !== n.m || prev.offset + prev.duration <= n.offset,
        `Overlapping notes in measure ${label(n.m)}. Split each voice into its own part.`,
      );
      const contiguous =
        !!prev &&
        ((prev.m === n.m && prev.offset + prev.duration === n.offset) ||
          (prev.m === n.m - 1 && prev.offset + prev.duration === lengths[prev.m] && n.offset === 0));
      const own = new Map<number, Syllable>();
      for (const l of [...n.lyrics].sort((a, b) => a.number - b.number))
        if (!own.has(verseOf(l.number))) own.set(verseOf(l.number), l.syllable);
      out.push({ ...n, joinable: n.tieStop && contiguous && prev!.midi === n.midi, own, sung: new Map() });
    }
    return { notes: out, primary };
  };
  const vocal = ordered.map((l) => [
    vvoice(l.notes, true),
    ...(splits.get(l) ?? []).map((s) => vvoice(s.notes, false)),
  ]);
  if (chordPitches || alignedPitches || splits.size)
    note({
      key: "divisi",
      rule: "divisi",
      summary: `${chordPitches + alignedPitches} divisi pitches sung as chords${splits.size ? `; ${[...splits.values()].flat().length} divisi passages with their own rhythm became extra voices` : ""}.`,
    });

  // Words per verse. Verse n is sung on the nth pass. A note without that
  // verse keeps silent if another line has it in the same measure, and
  // otherwise repeats its text. A voice without words shares the syllable
  // printed at the same attack: from a voice with the same rhythm in the
  // measure, or any voice when all agree and it is not in a melisma.
  const voices = vocal.flat();
  const verses = parts[0].measures.map(() => new Set<number>());
  for (const p of playOrder({ ...draft, throughs })) verses[p.m].add(p.pass);
  const byMeasure = voices.map((v) => {
    const map = parts[0].measures.map(() => [] as VNote[]);
    for (const n of v.notes) map[n.m].push(n);
    return map;
  });
  for (let m = 0; m < count; m++)
    for (const verse of verses[m]) {
      const first = (n: VNote) =>
        n.own.get(verse) ?? (n.own.size && !sungIn[m].has(verse) ? n.own.get(Math.min(...n.own.keys())) : undefined);
      const w0 = voices.map((_, v) => byMeasure[v][m].map(first));
      const split = new Set(
        voices.flatMap((_, v) => byMeasure[v][m].filter((n, i) => n.joinable && w0[v][i]?.text).map((n) => n.offset)),
      );
      const joined = voices.map((voice, v) => {
        const worded = w0[v].some(Boolean);
        return byMeasure[v][m].map(
          (n, i) => n.joinable && !w0[v][i]?.text && !(voice.primary && split.has(n.offset) && !worded),
        );
      });
      const rhythm = voices.map((_, v) =>
        byMeasure[v][m]
          .filter((_, i) => !joined[v][i])
          .map((n) => n.offset)
          .join(" "),
      );
      const sources = new Map<number, { v: number; s: Syllable }[]>();
      voices.forEach((voice, v) => {
        if (!voice.primary) return;
        byMeasure[v][m].forEach((n, i) => {
          if (!joined[v][i] && w0[v][i]?.text)
            sources.set(n.offset, [...(sources.get(n.offset) ?? []), { v, s: w0[v][i]! }]);
        });
      });
      voices.forEach((voice, v) =>
        byMeasure[v][m].forEach((n, i) => {
          let word = joined[v][i] ? undefined : w0[v][i];
          const from = sources.get(n.offset);
          if (!word && !joined[v][i] && voice.primary && from) {
            const twin = from.find((s) => rhythm[s.v] === rhythm[v]);
            if (twin) word = twin.s;
            else if (!n.held && new Set(from.map((s) => syllableWord(s.s))).size === 1) word = from[0].s;
          }
          if (word) n.sung.set(verse, word);
        }),
      );
    }

  // Store the smallest set of syllables that plays back as decided: the
  // printed lyrics, plus any verse unroll would otherwise get wrong. An
  // empty syllable holds the note silently in that verse.
  let filled = 0,
    silenced = 0;
  const stored = voices.map((voice) => {
    const lyrics = voice.notes.map((n) => new Map(n.own));
    for (let changed = true; changed;) {
      changed = false;
      const sung = parts[0].measures.map(() => new Set<number>());
      voice.notes.forEach((n, i) => lyrics[i].forEach((_, v) => sung[n.m].add(v)));
      voice.notes.forEach((n, i) => {
        for (const verse of [...verses[n.m]].sort((a, b) => a - b)) {
          const own = lyrics[i];
          const lowest = own.size ? own.get(Math.min(...own.keys())) : undefined;
          const got = own.has(verse) ? syllableWord(own.get(verse)) : sung[n.m].has(verse) ? "" : syllableWord(lowest);
          const want = n.sung.get(verse);
          if (got === syllableWord(want)) continue;
          own.set(verse, want ?? { text: "", syllabic: "single" });
          if (want) filled++;
          else silenced++;
          sung[n.m].add(verse);
          changed = true;
        }
      });
    }
    return lyrics;
  });
  if (filled)
    note({
      key: "shared-lyrics",
      rule: "shared-lyrics",
      summary: `Copied ${filled} syllables into voices that sing them without their own lyrics.`,
    });
  if (silenced)
    note({
      key: "held-syllables",
      rule: "shared-lyrics",
      summary: `${silenced} notes hold the previous syllable in a verse where they have no text.`,
    });

  // Tempo marks, in quarter notes per minute.
  const marks = new Map<number, Map<number, number>>();
  let dropped = 0;
  for (const part of parts)
    part.measures.forEach((m, i) => {
      for (const d of m.directions) {
        const bpm = Math.round(Number(d.sound.tempo) || d.metronome || 0);
        if (!bpm) continue;
        if (bpm < 20 || bpm > 300) {
          dropped++;
          continue;
        }
        let bar = i,
          offset = d.offset;
        if (offset >= lengths[bar]) {
          if (bar + 1 >= count) continue;
          bar++;
          offset = 0;
        }
        const local = marks.get(bar) ?? new Map<number, number>();
        if (!local.has(offset)) local.set(offset, bpm);
        marks.set(bar, local);
      }
    });
  if (dropped)
    note({
      key: "tempo-range",
      rule: "tempo",
      severity: "warning",
      summary: `Ignored ${dropped} tempo marks outside 20–300 BPM.`,
    });
  const bpm = marks.get(0)?.get(0) ?? 88;
  if (!marks.get(0)?.has(0))
    note({
      key: "tempo",
      rule: "tempo",
      severity: "warning",
      summary: "No metronome mark at the start. Assumed 88 BPM.",
      detail: "Add a metronome mark to the first measure.",
    });
  const tempos: TempoMark[] = [];
  let current = bpm,
    since = 0;
  // A repeated mark is redundant, unless the music can skip here past the one
  // before it: from an ending into the next, or to the coda.
  const skipped = (m: number) => measures.slice(since + 1, m + 1).some((x) => x.ending || x.coda);
  for (const [m, local] of [...marks].sort(([a], [b]) => a - b))
    for (const [offset, value] of [...local].sort(([a], [b]) => a - b)) {
      if (value === current && !skipped(m)) continue;
      tempos.push({ m, offset, bpm: value });
      current = value;
      since = m;
    }

  // Assemble with stable ids.
  let noteId = 0;
  const toNotes = (voice: VVoice, lyrics: Map<number, Syllable>[], withLyrics: boolean): Note[] =>
    voice.notes.map((n, i) => {
      const next = voice.notes[i + 1];
      const contiguous =
        next &&
        (next.m === n.m
          ? next.offset === n.offset + n.duration
          : next.m === n.m + 1 && next.offset === 0 && n.offset + n.duration === lengths[n.m]);
      const ties = n.tied.filter((k) => contiguous && next.pitches.some((p) => midiOf(p) === midiOf(n.pitches[k])));
      const chord = n.pitches.length > 1 || (next?.pitches.length ?? 0) > 1;
      const full = chord
        ? next?.joinable && ties.length === n.pitches.length && next?.pitches.length === ties.length
        : next?.joinable;
      const words = withLyrics ? [...lyrics[i]].sort(([a], [b]) => a - b) : [];
      return {
        id: "n" + ++noteId,
        m: n.m,
        offset: n.offset,
        duration: n.duration,
        ...(n.written ? { written: n.written } : {}),
        pitches: n.pitches,
        ...(n.pitches.length > 1 ? { explicit: true } : {}),
        ...(full ? { tie: true } : chord && ties.length ? { ties } : {}),
        ...(words.length ? { lyrics: Object.fromEntries(words.map(([v, s]) => [String(v), s])) } : {}),
      };
    });
  const firstVoice = vocal.map((_, i) => vocal.slice(0, i).flat().length);
  function notationFor(line: Line) {
    const part = parts[line.part];
    let clef: Clef | undefined;
    const matches = (staff: number, voice?: string) =>
      line.staff === staff && (!voice || line.key === part.id + ":" + staff + ":" + voice);
    const marks = part.measures.flatMap((measure, m) => {
      const local = measure.marks.flatMap(({ staff, voice, ...mark }) =>
        matches(staff, voice) ? [{ ...mark, m }] : [],
      );
      for (const n of measure.notes) {
        if (!matches(n.staff, n.voice)) continue;
        const next = clefOf(n.clef);
        if (next && clef && next !== clef) local.push({ kind: "clef", value: next, offset: n.offset, m });
        if (next) clef = next;
      }
      return local.sort((a, b) => a.offset - b.offset);
    });

    const rests = parts[line.part].measures.flatMap((measure, m) =>
      measure.notes.flatMap((n) =>
        n.rest && n.written && n.duration > 0 && line.key === parts[line.part].id + ":" + n.staff + ":" + n.voice
          ? [{ m, offset: n.offset, duration: n.duration, written: n.written }]
          : [],
      ),
    );
    return { ...(marks.length ? { marks } : {}), ...(rests.length ? { rests } : {}) };
  }
  const vocalOut: Part[] = ordered.map((_, i) => {
    const id = "P" + (i + 1);
    return {
      id,
      name: names[i],
      role: "voice",
      clef: clefs[i],
      voices: vocal[i].slice(0, 8).map((voice, j) => ({
        id: `${id}V${j + 1}`,
        name: j ? `${names[i]} div. ${j + 1}` : names[i],
        ...notationFor(j ? splits.get(ordered[i])![j - 1] : ordered[i]),
        notes: toNotes(voice, stored[firstVoice[i] + j], true),
      })),
    };
  });
  let extra = 0;
  const accompaniment: Part[] = parts.flatMap((part, index) => {
    if (roles[index] !== "accompaniment") return [];
    const byStaff = new Map<number, Line[]>();
    for (const line of readLines(index, false)) byStaff.set(line.staff, [...(byStaff.get(line.staff) ?? []), line]);
    return [...byStaff].map(([staff, staffLines]) => {
      const id = "P" + (vocalOut.length + ++extra);
      const name = displayName(part, index) + (byStaff.size > 1 ? ` ${staff}` : "");
      return {
        id,
        name,
        role: "accompaniment" as const,
        clef: clefOf(staffLines[0].notes.find((n) => n.clef)?.clef) ?? "treble",
        voices: staffLines.slice(0, 8).map((line, j) => {
          // Clip notes that overlap within a voice; accompaniment is not scored.
          const notes: LNote[] = [];
          for (const n of line.notes) {
            const prev = notes.at(-1);
            if (prev && prev.m === n.m && prev.offset + prev.duration > n.offset) {
              prev.duration = n.offset - prev.offset;
              if (prev.duration <= 0) notes.pop();
            }
            notes.push({ ...n });
          }
          const voice = vvoice(notes, false);
          return {
            ...notationFor(line),
            id: `${id}V${j + 1}`,
            name: j ? `${name} ${j + 1}` : name,
            notes: toNotes(voice, [], false),
          };
        }),
      };
    });
  });

  const fileTitle = raw.file
    .split("/")
    .pop()!
    .replace(/(\.musicxml)?\.(xml|musicxml|mxl)$/i, "");
  const score: Score = {
    schemaVersion: SCHEMA_VERSION,
    title: (raw.title || raw.movementTitle || fileTitle || "Untitled").slice(0, 300),
    composer: raw.composer.slice(0, 300),
    ...(raw.lyricist ? { lyricist: raw.lyricist.slice(0, 300) } : {}),
    ...(raw.arranger ? { arranger: raw.arranger.slice(0, 300) } : {}),
    bpm,
    measures,
    parts: [...vocalOut, ...accompaniment],
    tempos,
    throughs,
  };
  return { score, decisions };
}
