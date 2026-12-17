import { tempoClock, type TempoChange } from "@utantill/core/tempo";
import { signs, cMajor,type KeySignature } from "@utantill/core/keySignature";
import { DOMParser, type Element } from "@xmldom/xmldom";
import { unzipSync, strFromU8 } from "fflate";
import { parseMidi } from "midi-file";
import { parseBuffer } from "music-metadata";
import { PDFDocument } from "pdf-lib";
import {
  parts,
  voiceNames,
  pitch,
  type AssetCheck,
  type Song,
  type VoiceNote,
} from "@utantill/core/music";
import { versePeriod } from "@utantill/core/passes";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function children(node: Element, name?: string) {
  return Array.from(node.childNodes).filter(
    (n): n is Element => n.nodeType === 1 && (!name || n.localName === name),
  );
}
function text(node: Element, tag: string) {
  return node.getElementsByTagName(tag).item(0)?.textContent?.trim() ?? "";
}
function xml(data: Uint8Array) {
  check(
    data.length <= 12 * 1024 * 1024,
    "MusicXML must be smaller than 12 MB.",
  );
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
function unpack(data: Uint8Array) {
  let bytes = 0,
    files = 0;
  const entries = unzipSync(data, {
    filter: (f) => {
      if (f.name.endsWith("/") || /(^|\/)(__MACOSX|\.)/.test(f.name))
        return false;
      bytes += f.originalSize;
      check(
        ++files <= 80 && bytes <= 128 * 1024 * 1024,
        "Too many files or more than 128 MB unpacked.",
      );
      return true;
    },
  });
  return Object.entries(entries);
}
function scoreRoot(file: string, bytes: Uint8Array) {
  if (!/\.mxl$/i.test(file)) return xml(bytes);
  const entries = unpack(bytes);
  const manifest = entries.find(([n]) => n === "META-INF/container.xml");
  const path =
    manifest &&
    xml(manifest[1])
      .getElementsByTagName("rootfile")
      .item(0)
      ?.getAttribute("full-path");
  const body = entries.find(([n]) => n === path);
  check(body, "Missing score inside MXL.");
  return xml(body[1]);
}
const round = (v: number) => Math.round(v * 1e6) / 1e6;
// A printed verse label such as "2. Du", "mf 2. Du" or "(mf) 2. Du" is not sung,
// whichever lyric line it is on. Neither is a footnote mark such as "*" or "*)".
const verseLabel = /^(?:\(?(?:p{1,4}|mp|mf|f{1,4}|sfz?|fp|rfz?)\)?\s+)?\d{1,2}\.\s+/;
const partNumber = (name: string) =>
  parts.findIndex((p) =>
    new RegExp("(?:^|[^a-z])(?:" + p + "|" + p[0] + ")(?:$|[^a-z])", "i").test(
      name,
    ),
  );
function readKey(root:Element):KeySignature{
  const key=root.getElementsByTagName("key").item(0)
  if(!key)return cMajor
  const fifths=Number(text(key,"fifths"))
  if(!Number.isInteger(fifths)||Math.abs(fifths)>7)return cMajor
  return {fifths,mode:text(key,"mode")==="minor"?"minor":"major"}
}
type Line = { name: string; staff: string; notes: VoiceNote[] };
function separateDivisi(lines: Line[], measureCount: number) {
  // A short split must share a staff with a longer line. Never discard
  // a separate solo staff or resolve a tie between possible main voices.
  const splits: { host: Line; notes: VoiceNote[] }[] = [];
  let divisi = 0;
  if (lines.length > 4) {
    const bars = (l: Line) => new Set(l.notes.map(n => n.bar)).size;
    const limit = Math.max(1, Math.floor(measureCount / 10));
    const main = new Set(lines.filter(l => bars(l) > limit));
    const staves = new Set([...main].map(l => l.staff));
    const candidates = lines.filter(l => !main.has(l) && staves.has(l.staff));
    if (lines.length - candidates.length === 4) {
      const primary = lines.filter(l => main.has(l) || !staves.has(l.staff));

      const byBar = Array.from({ length: measureCount }, () => [] as { host: Line; n: VoiceNote }[]);
      for (const host of primary)
        for (const n of host.notes) byBar[n.bar].push({ host, n });
      // Preserve a short solo line or an independent text as its own voice.
      const matchesFor = (line: Line, note: VoiceNote) => byBar[note.bar].filter(({host,n})=>
        host.staff === line.staff && n.start < note.start + note.duration &&
        note.start < n.start + n.duration);
      if(candidates.some(line=>line.notes.some(note=>{
        const matches=matchesFor(line,note);
        return !matches.length || (note.word && !matches.some(m=>m.n.word===note.word));
      }))) return {splits,divisi};
      lines.splice(0, lines.length, ...primary);
      for (const line of candidates) {
        const groups = new Map<Line, VoiceNote[]>();
        for (const note of line.notes) {
          const matches = matchesFor(line,note);
          const aligned = matches.filter(({ n }) => n.start === note.start && n.duration === note.duration);
          const [{ host, n }] = (aligned.length ? aligned : matches).sort((a, b) =>
            Math.abs(a.n.midi - note.midi) - Math.abs(b.n.midi - note.midi));
          if (aligned.length) {
            const { name, midi, line } = note;
            (n.extra ??= []).push({ name, midi, line }, ...(note.extra ?? []));
            divisi++;
          } else {
            if (!groups.has(host)) groups.set(host, []);
            groups.get(host)!.push(note);
          }
        }
        for (const [host, notes] of groups) splits.push({ host, notes });
      }
    }
  }
  return { splits, divisi };
}

export function readScore(file: string, bytes: Uint8Array): Song {
  const root = scoreRoot(file, bytes);
  check(
    root.localName === "score-partwise",
    "Export a partwise MusicXML score.",
  );

  const title =
    text(root, "work-title") ||
    text(root, "movement-title") ||
    file
      .split("/")
      .pop()!
      .replace(/\.[^.]+$/, "");
  const composer =
    Array.from(root.getElementsByTagName("creator"))
      .find((n) => n.getAttribute("type") === "composer")
      ?.textContent?.trim() || "";
  const names = new Map(
    Array.from(root.getElementsByTagName("score-part")).map((n) => [
      n.getAttribute("id"),
      text(n, "part-name"),
    ]),
  );
  const marks = new Map<number, Map<number, number>>();
  const scoreParts = children(root, "part");
  check(scoreParts.length > 0, "The score contains no parts.");
  const measures = children(scoreParts[0], "measure");
  // A shared signature may only be printed in one part.
  const changes = new Map<number, Song["meter"]>();
  for (const part of scoreParts) {
    children(part, "measure").forEach((m, bar) => {
      for (const attr of children(m, "attributes")) {
        for (const time of children(attr, "time")) {
          const beats = Number(text(time, "beats"));
          const unit = Number(text(time, "beat-type"));
          check(children(time, "beats").length === 1 && Number.isInteger(beats) &&
            beats >= 1 && beats <= 12 && [2, 4, 8].includes(unit),
            "Unsupported time signature in measure " + (bar + 1));
          const prev = changes.get(bar);
          check(!prev || (prev[0] === beats && prev[1] === unit),
            "Conflicting time signatures in measure " + (bar + 1));
          changes.set(bar, [beats, unit]);
        }
      }
    });
  }
  let active: Song["meter"] = [4, 4];
  const writtenMeters = measures.map((_, bar) => active = changes.get(bar) ?? active);
  const meter = writtenMeters[0];
  const lengths: number[] = [];
  const instruments = Array.from(root.getElementsByTagName("score-part")).map(
    (n) => text(n, "instrument-name") || text(n, "part-name"),
  );
  const ttbb =
    /tenor/i.test(instruments[0]) &&
    /bass/i.test(instruments.at(-1) ?? "") &&
    instruments.length === 2;
  const sibelius = /sibelius/i.test(text(root, "software"));
  let divisi = 0;
  const lines: Line[] = [];
  // Numbered lyrics are verses. Keep every verse until the played order is known.
  const verses = new Map<VoiceNote, Map<number, string>>();
  const tied = new Set<VoiceNote>();
  // Notes a voice holds its own syllable through, under a slur that starts on it.
  const melismas = new Set<VoiceNote>();
  const slurs = new Map<string, Set<string>>();
  const verseNumbers = measures.map(() => new Set<number>());
  // Lyric lines sounding at the same onset on one staff.
  const stacks = new Map<string, Set<number>>();
  for (const part of scoreParts) {
    const name = names.get(part.getAttribute("id")) || "";
    const measures = children(part, "measure");
    check(
      measures.length > 0 && measures.length <= 1000,
      "Expected between 1 and 1000 measures.",
    );
    check(
      !lengths.length || measures.length === lengths.length,
      "The parts have different measure counts.",
    );
    const voices = new Map<string, VoiceNote[]>();
    let divisions = 1,
      transpose = 0;
    measures.forEach((m, bar) => {
      let cursor = 0,
        end = 0,
        prior: VoiceNote | undefined;
      for (const item of children(m)) {
        if (item.localName === "attributes") {
          if (text(item, "divisions"))
            divisions = Number(text(item, "divisions"));
          if (text(item, "chromatic"))
            transpose =
              Number(text(item, "chromatic")) +
              12 * Number(text(item, "octave-change"));
          check(
            divisions > 0 && Number.isFinite(divisions),
            "Invalid divisions.",
          );
          // Sibelius tenor exports already encode the sounding octave in pitch.
          if (
            sibelius &&
            transpose === -12 &&
            text(item, "clef-octave-change") === "-1"
          )
            transpose = 0;
          check(transpose % 12 === 0, "Export parts in concert pitch.");
          continue;
        }
        if (item.localName === "direction" || item.localName === "sound") {
          const sound = item.localName === "sound" ? item : children(item, "sound")[0];
          const bpm = Math.round(Number(sound?.getAttribute("tempo") || text(item, "per-minute")));
          if (bpm) {
            const offset = round(cursor + Number(text(item, "offset")) / divisions);
            check(bpm >= 40 && bpm <= 160 && offset >= 0, "Invalid tempo in measure " + (bar+1));
            const local = marks.get(bar) ?? new Map<number, number>();
            check(!local.has(offset) || local.get(offset) === bpm, "Conflicting tempos in measure " + (bar+1));
            local.set(offset, bpm);
            marks.set(bar, local);
          }
          continue;
        }
        if (!["forward", "backup", "note"].includes(item.localName ?? ""))
          continue;
        if (children(item, "grace").length) continue;
        const simultaneous = children(item, "chord").length > 0;
        const duration = Number(text(item, "duration")) / divisions;
        check(
          Number.isFinite(duration) && duration > 0,
          "Invalid note duration in measure " + (bar + 1),
        );
        const start = cursor;
        if (!simultaneous)
          cursor += item.localName === "backup" ? -duration : duration;
        check(cursor >= -0.00001, "Invalid backup in measure " + (bar + 1));
        end = Math.max(cursor, end);
        if (item.localName !== "note" || children(item, "rest").length)
          continue;
        const step = text(item, "step"),
          octave = text(item, "octave"),
          alter = Number(text(item, "alter"));
        check(
          /^[A-G]$/.test(step) &&
            /^[0-8]$/.test(octave) &&
            Number.isInteger(alter) && Math.abs(alter) <= 2,
          "Unsupported pitch in measure " + (bar + 1),
        );
        const sounding = String(Number(octave) + transpose / 12);
        const n = pitch(step + sounding);
        n.name =
          step + signs[alter + 2] + sounding;
        n.midi += alter;
        if (simultaneous) {
          check(prior, "Chord missing primary note.");
          (prior.extra ??= []).push(n);
          divisi++;
          continue;
        }
        const key =
          (text(item, "staff") || "1") + ":" + (text(item, "voice") || "1");
        const track = voices.get(key) ?? [];
        const sung = new Map<number, string>();
        children(item, "lyric").forEach((lyric, i) => {
          const label = /(\d+)\D*$/.exec(lyric.getAttribute("number") ?? "");
          const number = label && +label[1] > 0 ? +label[1] : i + 1;
          const syllable = text(lyric, "text").replace(verseLabel, "").replace(/\*+\)?/g, "").trim();
          if (!syllable) return;
          if (sung.has(number)) return;
          sung.set(number, syllable + (["begin", "middle"].includes(text(lyric, "syllabic")) ? "-" : ""));
          verseNumbers[bar].add(number);
          const at = [scoreParts.indexOf(part), text(item, "staff") || "1", bar, round(start)].join(":");
          stacks.set(at, (stacks.get(at) ?? new Set()).add(number));
        });
        const word = sung.values().next().value ?? "";
        const prev = track.at(-1);
        const open = slurs.get(key) ?? new Set<string>();
        const held = !sung.size && open.size > 0;
        // A new syllable ends the melisma, even when a slur's stop is missing.
        if (sung.size) open.clear();
        // Only a slur from the voice's own syllable marks a melisma; in a voice
        // that borrows its words a slur is often just phrasing.
        for (const slur of children(item, "notations").flatMap(x => children(x, "slur"))) {
          const id = slur.getAttribute("number") ?? "1";
          if (slur.getAttribute("type") === "start" && sung.size) open.add(id);
          else if (slur.getAttribute("type") === "stop") open.delete(id);
        }
        slurs.set(key, open);
        const note = {
          ...n,
          word,
          cents: 0,
          bar,
          start: round(start),
          duration: round(duration),
        };
        // Keep the second note of a tie until the verses are known: a verse
        // that puts a syllable on it sings it as its own note.
        if (prev && prev.midi === n.midi &&
          children(item, "tie").some((t) => t.getAttribute("type") === "stop"))
          tied.add(note);
        if (sung.size) verses.set(note, sung);
        if (held) melismas.add(note);
        track.push(note);
        prior = note;
        voices.set(key, track);
      }
      // A measure lasts as long as its notes, so pickups and irregular bars
      // such as a free recitative keep their written length.
      const [beats, unit] = writtenMeters[bar];
      const length = round(end || beats * 4 / unit);
      check(
        lengths[bar] === undefined || lengths[bar] === length,
        "Parts are out of sync at measure " + (bar + 1),
      );
      lengths[bar] = length;
    });
    for (const [key, track] of [...voices].sort(([a], [b]) =>
      a.localeCompare(b, undefined, { numeric: true }),
    ))
      lines.push({ name, notes: track, staff: scoreParts.indexOf(part) + ":" + key.split(":")[0] });
  }
  const { splits, divisi: aligned } = separateDivisi(lines, measures.length);
  divisi += aligned;
  check(
    lines.length >= 1 && lines.length <= 16,
    "Found " +
      lines.length +
      " pitched voices. Export between 1 and 16 vocal lines.",
  );
  const indexes = lines.map((l) => partNumber(l.name));
  const named = lines.length === 4 && indexes.every((n) => n >= 0) && new Set(indexes).size === 4;
  // Play the measures in order, taking each backward repeat until its section
  // has had all its passes. A volta ending plays only in the passes it lists.
  const barMarks = (i: number, name: string) => children(measures[i], "barline").flatMap(b => children(b, name));
  const endings: (number[] | undefined)[] = [];
  let open: number[] | undefined;
  for (let i = 0; i < measures.length; i++) {
    const marks = barMarks(i, "ending");
    // Some exports start the next ending on the same measure; the first one counts.
    const start = marks.find(e => e.getAttribute("type") === "start");
    if (start) open = (start.getAttribute("number") ?? "").match(/\d+/g)?.map(Number);
    endings.push(open);
    // An ending closes at its stop mark, or else at its backward repeat.
    if (marks.some(e => e.getAttribute("type") !== "start") ||
      barMarks(i, "repeat").some(n => n.getAttribute("direction") === "backward"))
      open = undefined;
  }
  // A section without a repeat count plays once per number its endings use.
  const passesAt = (start: number, i: number, mark: Element) => {
    if (mark.getAttribute("times")) return Number(mark.getAttribute("times"));
    let last = i;
    while (endings[last + 1]) last++;
    return Math.max(2, ...endings.slice(start, last + 1).flatMap(e => e ?? []));
  };
  const order: number[] = [];
  let repeatStart = 0, turn = 1;
  for (let i = 0; i < measures.length; i++) {
    check(order.length <= 4000, "The expanded score is longer than 4000 bars.");
    const repeats = barMarks(i, "repeat");
    if (repeats.some(n => n.getAttribute("direction") === "forward") && i !== repeatStart) {
      repeatStart = i;
      turn = 1;
    }
    if (endings[i] && !endings[i]!.includes(turn)) continue;
    order.push(i);
    const again = repeats.find(n => n.getAttribute("direction") === "backward");
    if (!again) continue;
    const times = passesAt(repeatStart, i, again);
    check(Number.isInteger(times) && times >= 2 && times <= 8, "Unsupported repeat count.");
    if (turn < times) {
      turn++;
      i = repeatStart - 1;
    } else {
      repeatStart = i + 1;
      turn = 1;
    }
  }
  // A lyric line is a further verse when it is printed under the first verse
  // and spans at least half as many measures. Other lines, such as Sibelius
  // chorus or above-staff text or words for another voice, extend the first.
  const coverage = (v: number) => verseNumbers.filter((set) => set.has(v)).length;
  const stacked = new Map<number, [number, number]>();
  for (const set of stacks.values())
    for (const v of set) {
      const [under, all] = stacked.get(v) ?? [0, 0];
      stacked.set(v, [under + Number(set.has(1)), all + 1]);
    }
  const verseLines = [
    1,
    ...[...stacked]
      .filter(([v, [under, all]]) => v > 1 && under >= all * 0.8 && coverage(v) * 2 >= coverage(1))
      .map(([v]) => v)
      .sort((a, b) => a - b),
  ];
  const verseCount = verseLines.length;
  const verseOf = (number: number) => verseLines.indexOf(number) + 1 || 1;
  const sungIn = verseNumbers.map((set) => new Set([...set].map(verseOf)));
  // A bar is on its nth pass the nth time it is heard. A volta ending takes
  // the pass of the bar it follows, so a third ending sings the third verse.
  const passesOf = (played: number[]) => {
    const seen = new Map<number, number>();
    return played.reduce<number[]>((passes, i, k) => {
      seen.set(i, (seen.get(i) ?? 0) + 1);
      passes.push(endings[i] && k ? passes[k - 1] : seen.get(i)!);
      return passes;
    }, []);
  };
  // Stacked verses without repeat marks mean the whole song is sung once per verse.
  const reached = new Map<number, number>();
  passesOf(order).forEach((p, k) => reached.set(order[k], Math.max(p, reached.get(order[k]) ?? 0)));
  const throughs = Math.max(
    1,
    ...sungIn.map((set, i) => (set.size ? Math.ceil(Math.max(...set) / (reached.get(i) ?? 1)) : 1)),
  );
  check(throughs <= 8, "Found more than 8 verses for one passage. Remove extra lyric lines.");
  const once = order.length;
  for (let n = 1; n < throughs; n++) order.push(...order.slice(0, once));
  check(order.length <= 4000, "The expanded score is longer than 4000 bars.");
  const pass = passesOf(order);
  // Sing verse n on the nth pass. A note without that verse keeps silent if
  // another line has it in the same measure, and otherwise repeats its text.
  const lyricFor = (n: VoiceNote, written: number, time: number) => {
    const sung = verses.get(n);
    if (!sung) return n.word;
    const own = new Map<number, string>();
    for (const [number, syllable] of [...sung].sort(([a], [b]) => a - b))
      if (!own.has(verseOf(number))) own.set(verseOf(number), syllable);
    if (own.has(time)) return own.get(time)!;
    if (sungIn[written].has(time)) return "";
    return own.get(Math.min(...own.keys()))!;
  };
  const boundaries = [0];
  for (const index of order)
    boundaries.push(round(boundaries.at(-1)! + lengths[index]));
  let activeKey = cMajor;
  const writtenKeys = measures.map(m => {
    if (m.getElementsByTagName("key").length) activeKey = readKey(m);
    return activeKey;
  });
  const expandedKeys = order.map(i => writtenKeys[i]);
  const keyChanges = expandedKeys.flatMap((key, bar) => {
    const previous = expandedKeys[bar - 1];
    return previous && (previous.mode !== key.mode || previous.fifths !== key.fifths) ? [{bar, key}] : [];
  });
  const meters = order.map(i => writtenMeters[i]);
  // Played bar and onset of each tied note that a verse sings a syllable on.
  const splitTies = new Set<string>();
  const heldSyllables = new Set<VoiceNote>();
  const heldTies = new Map<VoiceNote, string>();
  const expand = (notes: VoiceNote[]) => {
    const byBar = measures.map(() => [] as VoiceNote[]);
    for (const n of notes) byBar[n.bar].push(n);
    return order.flatMap((written, bar) =>
      byBar[written].map(n => {
        const note = { ...n, bar, word: lyricFor(n, written, pass[bar]) };
        if (melismas.has(n)) heldSyllables.add(note);
        if (tied.has(n)) {
          const at = bar + ":" + n.start;
          heldTies.set(note, at);
          if (note.word) splitTies.add(at);
        }
        return note;
      }));
  };
  // A voice holds a tie unless it sings a syllable on the second note. A voice
  // without words of its own in the bar may borrow one where another voice's
  // tie splits. Starts are absolute here, so a repeat jump never joins notes.
  const joinTies = (track: VoiceNote[], keep: (n: VoiceNote) => boolean) =>
    track.reduce<VoiceNote[]>((kept, n) => {
      const prev = kept.at(-1);
      if (heldTies.has(n) && !keep(n) && prev && prev.midi === n.midi &&
        Math.abs(prev.start + prev.duration - n.start) < 1e-5)
        prev.duration = round(prev.duration + n.duration);
      else kept.push(n);
      return kept;
    }, []);
  const borrowing = (track: VoiceNote[]) => {
    const worded = new Set(track.filter(n => n.word).map(n => n.bar));
    return (n: VoiceNote) => !!n.word || (splitTies.has(heldTies.get(n)!) && !worded.has(n.bar));
  };
  const bpm = marks.get(0)?.get(0) ?? 88;
  const tempos: TempoChange[] = [];
  let tempo = bpm;
  order.forEach((written, bar) => {
    const local = marks.get(written);
    if (!local) return;
    for (const [offset, target] of [...local].sort(([a],[b]) => a-b)) {
      if (target === tempo) continue;
      const start = round(boundaries[bar] + offset);
      check(start < boundaries[bar+1], "Tempo outside measure " + (bar+1));
      tempos.push({ start, end: start, bpm: target });
      tempo = target;
    }
  });
  const primary = named ? parts.map((_, i) => lines[indexes.indexOf(i)]) : lines;
  const custom = primary.length !== 4 ||
    (!ttbb && !named && new Set(primary.map(l=>l.name)).size===4 && primary.every(l=>l.name.trim()));
  const used = new Set<string>();
  const voices = primary.map(({name}, i) => {
    const base = name.trim().slice(0,40) || "Voice " + (i+1);
    let label = base, j = 1;
    while (used.has(label)) label = base + " " + (++j);
    used.add(label);
    return label;
  });
  const clefs = primary.map(({name, notes}) => {
    const family = partNumber(name);
    if (family >= 0) return family;
    const mean = notes.reduce((sum,n) => sum+n.midi, 0) / notes.length;
    return mean < 52 ? 3 : mean < 60 ? 2 : 0;
  });
  const tracks = primary.map(line => expand(line.notes));
  const backing = splits.map(({ host, notes }) => ({
    channel: primary.indexOf(host), notes: expand(notes),
  }));
  const allTracks = [...tracks, ...backing.map(b => b.notes)];
  for (const track of allTracks) {
    let end = 0;
    for (const n of track) {
      n.start = round(n.start + boundaries[n.bar]);
      check(
        n.start >= end - 0.00001,
        "Overlapping notes in measure " +
          (n.bar + 1) +
          ". Split each voice into its own part.",
      );
      end = n.start + n.duration;
    }
  }
  tracks.forEach((track, i) => (tracks[i] = joinTies(track, borrowing(track))));
  for (const b of backing) b.notes = joinTies(b.notes, n => !!n.word);
  check([...tracks, ...backing.map(b => b.notes)].flat().length <= 30000, "Score exceeds 30,000 notes.");
  // Share syllables printed for one voice with voices that have none at the
  // same attack. Where voices sing different syllables there, borrow from a
  // voice with the same rhythm in the bar. A note in a melisma of its voice's
  // own syllable only borrows from such a voice.
  const rhythm = tracks.map(track => {
    const bars = new Map<number, string>();
    for (const n of track) bars.set(n.bar, (bars.get(n.bar) ?? "") + n.start + " ");
    return bars;
  });
  const sung = new Map<number, { voice: number; word: string }[]>();
  tracks.forEach((track, voice) => {
    for (const n of track)
      if (n.word) (sung.get(n.start) ?? sung.set(n.start, []).get(n.start)!).push({ voice, word: n.word });
  });
  tracks.forEach((track, voice) => {
    for (const n of track) {
      const sources = sung.get(n.start);
      if (n.word || !sources) continue;
      const twin = sources.find(s => rhythm[s.voice].get(n.bar) === rhythm[voice].get(n.bar));
      if (twin) n.word = twin.word;
      else if (!heldSyllables.has(n) && new Set(sources.map(s => s.word)).size === 1)
        n.word = sources[0].word;
    }
  });
  // A borrowed split that found no syllable to share is held after all.
  tracks.forEach((track, i) => (tracks[i] = joinTies(track, n => !!n.word)));
  const assets: AssetCheck[] = [
    {
      file,
      status: "score",
      detail:
        lengths.length +
        " written measures · " +
        order.length +
        " played · " +
        tracks.flat().length +
        " notes · " +
        (custom ? primary.length + " voices" : ttbb
          ? "TTBB"
          : named
            ? "SATB names matched"
            : "SATB assigned from score order") +
        (divisi
          ? " · " +
            divisi +
            " divisi pitches"
          : "") +
        (backing.length ? " · independent divisi in accompaniment" : "") +
        (throughs > 1
          ? " · " + verseCount + " verses, sung through " + throughs + " times"
          : verseCount > 1
            ? " · " + verseCount + " verses"
            : "") +
        (marks.get(0)?.has(0) ? "" : " · assumed 88 BPM"),
    },
  ];
  return {
    key: expandedKeys[0],
    ...(keyChanges.length ? {keyChanges} : {}),
    ...(custom ? { voices, clefs } : {}),
    ...(tempos.length ? { tempos } : {}),
    voicing: ttbb ? "TTBB" : "SATB",
    id: "",
    revision: 1,
    title,
    composer,
    bpm,
    meter,
    ...(meters.some(m => m[0] !== meter[0] || m[1] !== meter[1]) ? { meters } : {}),
    ...(backing.length ? { backing } : {}),
    boundaries,
    writtenBars: order,
    barLabels: measures.map((m, i) => m.getAttribute("number")?.trim().slice(0, 12) || String(i + 1)),
    tracks,
    assets,
  };
}

function midiCheck(song: Song, file: string, data: Uint8Array): AssetCheck {
  const midi = parseMidi(data),
    ppq = midi.header.ticksPerBeat;
  check(
    ppq && midi.header.format !== 2,
    "MIDI needs a common musical time base.",
  );
  const events: { start: number; midi: number; duration: number }[] = [];
  let tempoOK = true;
  const clock = tempoClock(song);
  for (const track of midi.tracks) {
    let ticks = 0;
    const open = new Map<number, typeof events>();
    for (const event of track) {
      ticks += event.deltaTime;
      const start = ticks / ppq;
      if (
        event.type === "setTempo" &&
        Math.abs(60000000 / event.microsecondsPerBeat - clock.bpm(start)) > 1
      )
        tempoOK = false;
      if (
        (event.type !== "noteOn" && event.type !== "noteOff") ||
        event.channel === 9
      )
        continue;
      const key = 128 * event.channel + event.noteNumber;
      const queue = open.get(key) ?? [];
      if (event.type === "noteOn" && event.velocity) {
        const note = { midi: event.noteNumber, start, duration: 0 };
        events.push(note);
        queue.push(note);
        open.set(key, queue);
      } else {
        const note = queue.shift();
        if (note) note.duration = start - note.start;
      }
    }
  }
  check(events.length, "No pitched MIDI notes.");
  const hint =
    song.voicing === "TTBB" ? -1 : partNumber(file.split("/").pop()!);
  const options = !song.voices && hint >= 0 ? [hint] : [-1, ...song.tracks.keys()];
  // Exports of a strophic song may contain a single verse.
  const ends = [...new Set([song.boundaries.at(-1)!, song.boundaries[versePeriod(song)]])];
  const best = options
    .flatMap((i) => ends.map((end) => [i, end] as const))
    .map(([i, end]) => {
      const primary = i === -1 ? song.tracks.flat() : song.tracks[i];
      const backing = (song.backing ?? []).filter(b => i === -1 || b.channel === i);
      const expected = [...primary, ...backing.flatMap(b => b.notes)].filter(n => n.start < end - 1e-6).flatMap(n => [
        n, ...(n.extra ?? []).map(p => ({ midi: p.midi, start: n.start, duration: n.duration })),
      ]);
      const byPitch = new Map<number, typeof events>();
      for (const n of events) {
        const list = byPitch.get(n.midi) ?? [];
        list.push(n);
        byPitch.set(n.midi, list);
      }
      let hits = 0;
      for (const n of expected) {
        const list = byPitch.get(n.midi);
        const idx =
          list?.findIndex(
            (e) =>
              Math.abs(n.start - e.start) <= 0.08 &&
              Math.abs(n.duration - e.duration) <=
                Math.max(0.1, n.duration * 0.25),
          ) ?? -1;
        if (list && idx >= 0) {
          hits++;
          list.splice(idx, 1);
        }
      }
      return {
        label: voiceNames(song)[i] ?? song.voicing ?? "SATB",
        ratio: hits / Math.max(events.length, expected.length),
      };
    })
    .sort((a, b) => b.ratio - a.ratio)[0];
  return {
    file,
    status: best.ratio >= 0.95 && tempoOK ? "matched" : "mismatch",
    detail:
      best.label +
      " · " +
      Math.round(best.ratio * 1000) / 10 +
      "% of notes match pitch, onset and duration" +
      (tempoOK ? "" : " · tempo differs"),
  };
}
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, "");
async function inspect(
  song: Song,
  file: string,
  data: Uint8Array,
): Promise<AssetCheck> {
  if (/\.midi?$/i.test(file)) return midiCheck(song, file, data);
  if (/\.(mp3|wav|flac|m4a|ogg|aac|opus)$/i.test(file)) {
    const { format, common } = await parseBuffer(
      data,
      { path: file, size: data.length },
      { duration: true },
    );
    const clock = tempoClock(song);
    check(format.duration, "Cannot determine audio length.");
    const lengths = [clock.time(song.boundaries.at(-1)!), clock.time(song.boundaries[versePeriod(song)])];
    const near = (t: number) => Math.abs(format.duration! - t) <= Math.max(1, t * 0.02);
    const ok = lengths.some(near);
    const expected = lengths.find(near) ?? lengths[0];
    return {
      file,
      status: ok ? "partial" : "mismatch",
      detail:
        format.duration.toFixed(2) +
        " s audio · " +
        expected.toFixed(2) +
        " s score · " +
        (ok ? "length only, alignment unverified" : "duration differs") +
        (common.title ? " · " + common.title : ""),
    };
  }
  if (/\.pdf$/i.test(file)) {
    const doc = await PDFDocument.load(data, { updateMetadata: false });
    const title = doc.getTitle();
    const matches = title && key(title) === key(song.title);
    return {
      file,
      status: matches ? "partial" : "unchecked",
      detail:
        doc.getPageCount() +
        " pages · " +
        (matches
          ? "title matches"
          : title
            ? "different title “" + title + "”"
            : "no title metadata") +
        " · notation unverified",
    };
  }
  return {
    file,
    status: "unchecked",
    detail: "Stored in the ZIP. No automatic check available.",
  };
}
function findScore(entries:ReturnType<typeof unpack>) {
  const scores = entries.filter(
    ([name]) =>
      /\.(musicxml|xml|mxl)$/i.test(name) && !name.includes("META-INF/"),
  );
  check(
    scores.length === 1,
    "Include exactly one .musicxml, .xml or .mxl score in the ZIP.",
  );
  return scores[0]
}
export async function inspectZip(bytes: Uint8Array) {
  const entries=unpack(bytes)
  const score=findScore(entries)
  const song = readScore(...score);
  for (const entry of entries) {
    if (entry === score) continue;
    try {
      song.assets.push(await inspect(song, ...entry));
    } catch {
      song.assets.push({
        file: entry[0],
        status: "mismatch",
        detail: "Cannot read this file. Check its format or remove it.",
      });
    }
  }
  return song;
}
