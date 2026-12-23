import { parseMidi } from "midi-file";
import { parseBuffer } from "music-metadata";
import { PDFDocument } from "pdf-lib";
import type { AssetCheck } from "@utantill/core/music";
import type { Performance, PlayedNote } from "@utantill/core/score";
import { tempoClock } from "@utantill/core/tempo";
import { check } from "./parse";

// Stage 4: compare the optional files in a bundle with the unrolled score.

// Played bars in one time through a song sung through several times, for
// exports that contain a single verse. The whole length otherwise.
function versePeriod(p: Performance) {
  const order = p.writtenBars ?? [];
  for (let n = 1; n <= order.length / 2; n++)
    if (order.length % n === 0 && order.every((w, i) => w === order[i % n])) return n;
  return order.length;
}

type Expected = { label: string; notes: PlayedNote[] };
function candidates(p: Performance): Expected[] {
  const vocal = p.tracks.flat();
  const byPart = new Map<string, PlayedNote[]>();
  p.lines.forEach((line, i) => byPart.set(line.part, [...(byPart.get(line.part) ?? []), ...p.tracks[i]]));
  return [
    { label: "All voices", notes: vocal },
    ...(p.accompaniment.length
      ? [{ label: "All voices and accompaniment", notes: [...vocal, ...p.accompaniment.flat()] }]
      : []),
    ...p.lines.filter((l) => !l.divisi).map((l) => ({ label: l.name, notes: byPart.get(l.part)! })),
  ];
}

function midiCheck(p: Performance, file: string, data: Uint8Array): AssetCheck {
  const midi = parseMidi(data),
    ppq = midi.header.ticksPerBeat;
  check(ppq && midi.header.format !== 2, "MIDI needs a common musical time base.");
  const events: { start: number; midi: number; duration: number }[] = [];
  let tempoOK = true;
  const clock = tempoClock(p);
  for (const track of midi.tracks) {
    let ticks = 0;
    const open = new Map<number, typeof events>();
    for (const event of track) {
      ticks += event.deltaTime;
      const start = ticks / ppq;
      if (event.type === "setTempo" && Math.abs(60000000 / event.microsecondsPerBeat - clock.bpm(start)) > 1)
        tempoOK = false;
      if ((event.type !== "noteOn" && event.type !== "noteOff") || event.channel === 9) continue;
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
  // Exports of a strophic song may contain a single verse.
  const ends = [...new Set([p.boundaries.at(-1)!, p.boundaries[versePeriod(p)]])];
  const best = candidates(p)
    .flatMap((c) => ends.map((end) => [c, end] as const))
    .map(([c, end]) => {
      const expected = c.notes
        .filter((n) => n.start < end - 1e-6)
        .flatMap((n) => [n, ...(n.extra ?? []).map((x) => ({ midi: x.midi, start: n.start, duration: n.duration }))]);
      const byPitch = new Map<number, typeof events>();
      for (const n of events) byPitch.set(n.midi, [...(byPitch.get(n.midi) ?? []), n]);
      let hits = 0;
      for (const n of expected) {
        const list = byPitch.get(n.midi);
        const i =
          list?.findIndex(
            (e) =>
              Math.abs(n.start - e.start) <= 0.08 &&
              Math.abs(n.duration - e.duration) <= Math.max(0.1, n.duration * 0.25),
          ) ?? -1;
        if (list && i >= 0) {
          hits++;
          list.splice(i, 1);
        }
      }
      return { label: c.label, ratio: hits / Math.max(events.length, expected.length) };
    })
    .sort((a, b) => b.ratio - a.ratio)[0];
  return {
    file,
    status: best.ratio >= 0.95 && tempoOK ? "matched" : "mismatch",
    detail: `${best.label} · ${Math.round(best.ratio * 1000) / 10}% of notes match pitch, onset and duration${tempoOK ? "" : " · tempo differs"}`,
  };
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, "");

export async function inspect(p: Performance, file: string, data: Uint8Array): Promise<AssetCheck> {
  if (/\.midi?$/i.test(file)) return midiCheck(p, file, data);
  if (/\.(mp3|wav|flac|m4a|ogg|aac|opus)$/i.test(file)) {
    const { format, common } = await parseBuffer(data, { path: file, size: data.length }, { duration: true });
    const clock = tempoClock(p);
    check(format.duration, "Cannot determine audio length.");
    const lengths = [clock.time(p.boundaries.at(-1)!), clock.time(p.boundaries[versePeriod(p)])];
    const near = (t: number) => Math.abs(format.duration! - t) <= Math.max(1, t * 0.02);
    const ok = lengths.some(near);
    const expected = lengths.find(near) ?? lengths[0];
    return {
      file,
      status: ok ? "partial" : "mismatch",
      detail: `${format.duration.toFixed(2)} s audio · ${expected.toFixed(2)} s score · ${ok ? "length only, alignment unverified" : "duration differs"}${common.title ? " · " + common.title : ""}`,
    };
  }
  if (/\.pdf$/i.test(file)) {
    const doc = await PDFDocument.load(data, { updateMetadata: false });
    const title = doc.getTitle();
    const matches = title && key(title) === key(p.title);
    return {
      file,
      status: matches ? "partial" : "unchecked",
      detail: `${doc.getPageCount()} pages · ${matches ? "title matches" : title ? "different title “" + title + "”" : "no title metadata"} · notation unverified`,
    };
  }
  return { file, status: "unchecked", detail: "Stored in the ZIP. No automatic check available." };
}
