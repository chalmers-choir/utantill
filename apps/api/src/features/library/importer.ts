import { cMajor,type KeySignature } from "@utantill/core/keySignature";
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
  const tempos = Array.from(root.getElementsByTagName("sound"))
    .map((n) => Number(n.getAttribute("tempo")))
    .filter(Boolean);
  const bpm = Math.round(tempos[0] || Number(text(root, "per-minute")) || 88);
  check(
    bpm >= 40 && bpm <= 160 && tempos.every((t) => Math.round(t) === bpm),
    "Use one fixed tempo from 40 to 160 BPM.",
  );
  const meter: [number, number] = [
    Number(text(root, "beats") || 4),
    Number(text(root, "beat-type") || 4),
  ];
  check(
    Number.isInteger(meter[0]) &&
      meter[0] >= 1 &&
      meter[0] <= 12 &&
      [2, 4, 8].includes(meter[1]),
    "Unsupported time signature.",
  );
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
  const lines: { name: string; notes: VoiceNote[] }[] = [];
  const scoreParts = children(root, "part");
  check(scoreParts.length > 0, "The score contains no parts.");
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
          check(
            !text(item, "beats") ||
              (+text(item, "beats") === meter[0] &&
                +text(item, "beat-type") === meter[1]),
            "Changing time signatures are unsupported.",
          );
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
            [-1, 0, 1].includes(alter),
          "Unsupported pitch in measure " + (bar + 1),
        );
        const sounding = String(Number(octave) + transpose / 12);
        const n = pitch(step + sounding);
        n.name =
          step + (alter === 1 ? "♯" : alter === -1 ? "♭" : "") + sounding;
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
        const lyric = children(item, "lyric")[0];
        const word = lyric
          ? text(lyric, "text") +
            (["begin", "middle"].includes(text(lyric, "syllabic")) ? "-" : "")
          : "";
        const prev = track.at(-1);
        if (
          children(item, "tie").some(
            (t) => t.getAttribute("type") === "stop",
          ) &&
          prev &&
          prev.midi === n.midi
        ) {
          prev.duration = round(prev.duration + duration);
        } else {
          track.push({
            ...n,
            word,
            cents: 0,
            bar,
            start: round(start),
            duration: round(duration),
          });
        }
        prior = track.at(-1);
        voices.set(key, track);
      }
      const length = round(end || (meter[0] * 4) / meter[1]);
      check(
        length <= (meter[0] * 4) / meter[1] + 0.00001,
        "Overfull measure " + (bar + 1),
      );
      check(
        lengths[bar] === undefined || lengths[bar] === length,
        "Parts are out of sync at measure " + (bar + 1),
      );
      lengths[bar] = length;
    });
    for (const [, track] of [...voices].sort(([a], [b]) =>
      a.localeCompare(b, undefined, { numeric: true }),
    ))
      lines.push({ name, notes: track });
  }
  check(
    lines.length === 4,
    "Found " +
      lines.length +
      " pitched voices. Export exactly four monophonic lines in SATB order.",
  );
  const indexes = lines.map((l) => partNumber(l.name));
  const named = indexes.every((n) => n >= 0) && new Set(indexes).size === 4;
  const measures = children(scoreParts[0], "measure");
  const order: number[] = [];
  let repeatStart = 0,
    ending = -1;
  for (const [i, m] of measures.entries()) {
    const repeats = Array.from(m.getElementsByTagName("repeat"));
    if (repeats.some((n) => n.getAttribute("direction") === "forward"))
      repeatStart = i;
    if (
      Array.from(m.getElementsByTagName("ending")).some(
        (n) =>
          n.getAttribute("type") === "start" &&
          n.getAttribute("number") === "1",
      )
    )
      ending = i;
    order.push(i);
    const again = repeats.find(
      (n) => n.getAttribute("direction") === "backward",
    );
    if (again) {
      const times = Number(again.getAttribute("times") || 2);
      check(
        Number.isInteger(times) && times >= 2 && times <= 8,
        "Unsupported repeat count.",
      );
      for (let pass = 1; pass < times; pass++) {
        for (
          let j = repeatStart;
          j <= (ending >= 0 && pass === times - 1 ? ending - 1 : i);
          j++
        )
          order.push(j);
      }
      repeatStart = i + 1;
      ending = -1;
    }
  }
  const boundaries = [0];
  for (const index of order)
    boundaries.push(round(boundaries.at(-1)! + lengths[index]));
  const byBar = lines.map((l) => {
    const result = measures.map(() => [] as VoiceNote[]);
    for (const n of l.notes) result[n.bar].push(n);
    return result;
  });
  const tracks = parts.map((_, i) =>
    order.flatMap((written, bar) =>
      byBar[named ? indexes.indexOf(i) : i][written].map((n) => ({
        ...n,
        bar,
      })),
    ),
  );
  for (const track of tracks) {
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
  check(tracks.flat().length <= 30000, "Score exceeds 30,000 notes.");
  // Share lyric syllables printed on just one staff at identical attacks.
  const lyrics = new Map<number, Set<string>>();
  for (const n of tracks.flat())
    if (n.word) {
      const words = lyrics.get(n.start) ?? new Set<string>();
      words.add(n.word);
      lyrics.set(n.start, words);
    }
  for (const n of tracks.flat()) {
    const words = lyrics.get(n.start);
    if (!n.word && words?.size === 1) n.word = [...words][0];
  }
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
        (ttbb
          ? "TTBB"
          : named
            ? "SATB names matched"
            : "SATB assigned from score order") +
        (divisi
          ? " · " +
            divisi +
            " chord tones in accompaniment, primary pitches scored"
          : "") +
        (tempos.length || text(root, "per-minute") ? "" : " · assumed 88 BPM"),
    },
  ];
  return {
    key:readKey(root),
    voicing: ttbb ? "TTBB" : "SATB",
    id: "",
    revision: 1,
    title,
    composer,
    bpm,
    meter,
    boundaries,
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
  for (const track of midi.tracks) {
    let ticks = 0;
    const open = new Map<number, typeof events>();
    for (const event of track) {
      ticks += event.deltaTime;
      const start = ticks / ppq;
      if (
        event.type === "setTempo" &&
        Math.abs(60000000 / event.microsecondsPerBeat - song.bpm) > 1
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
  const options = hint >= 0 ? [hint] : [4, 0, 1, 2, 3];
  const best = options
    .map((i) => {
      const expected = i === 4 ? song.tracks.flat() : song.tracks[i];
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
    const expected = (song.boundaries.at(-1)! * 60) / song.bpm;
    check(format.duration, "Cannot determine audio length.");
    const diff = format.duration - expected;
    const ok = Math.abs(diff) <= Math.max(1, expected * 0.02);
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
export function archivedKey(bytes:Uint8Array){
 return readKey(scoreRoot(...findScore(unpack(bytes))))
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
