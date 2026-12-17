import { keyAt, keyName, signs, writtenPitch } from "./keySignature";
import { voiceNames, type Song, type VoiceNote } from "./music";
import { barContext } from "./passes";

// A plain-text view of a score for agents and reviewers. Each bar lists the
// notes of every voice, then one syllable per attack. The same tokens are
// accepted by changesets, so a corrected bar can be copied back verbatim.
//
//   E4/q   pitch and duration     F#4/e.  dotted eighth
//   r/h    rest                   [C4 E4]/q  divisi chord, first pitch is the main line
//   G4/q~  tied into the next bar ~/q     the held part of a tie from the previous bar
//   durations: w h q e s t, dots, or quarter-note fractions such as 1/3 or 1.5

const named: [string, number][] = [
  ["w", 4],
  ["h", 2],
  ["q", 1],
  ["e", 0.5],
  ["s", 0.25],
  ["t", 0.125],
];
const eps = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < eps;
export const round = (v: number) => Math.round(v * 1e6) / 1e6;

export function formatDuration(d: number) {
  for (const [name, v] of named) {
    if (near(d, v)) return name;
    if (near(d, v * 1.5)) return name + ".";
    if (near(d, v * 1.75)) return name + "..";
  }
  for (let den = 1; den <= 12; den++) {
    const num = Math.round(d * den);
    if (near(num / den, d)) return den === 1 ? String(num) : num + "/" + den;
  }
  return String(round(d));
}

export function parseDuration(text: string) {
  const name = /^([whqest])(\.{0,2})$/.exec(text);
  if (name) {
    const base = named.find(([n]) => n === name[1])![1];
    return base * [1, 1.5, 1.75][name[2].length];
  }
  const fraction = /^(\d+)\/(\d+)$/.exec(text);
  if (fraction && +fraction[2] > 0) return +fraction[1] / +fraction[2];
  if (/^\d+(\.\d+)?$/.test(text)) return +text;
  return undefined;
}

const ascii = ["bb", "b", "", "#", "##"];
export const formatPitch = (name: string) => name[0] + ascii[signs.indexOf(name.slice(1, -1))] + name.slice(-1);

export function parsePitch(text: string) {
  const match = /^([A-G])(##|#|bb|b|n)?([0-8])$/.exec(text);
  if (!match) return undefined;
  const alter = ascii.indexOf(match[2] === "n" ? "" : (match[2] ?? ""));
  return writtenPitch(Number(match[3]) * 7 + "CDEFGAB".indexOf(match[1]), alter - 2);
}

const pitchToken = (n: Pick<VoiceNote, "name" | "extra">) =>
  n.extra?.length ? "[" + [n, ...n.extra].map((p) => formatPitch(p.name)).join(" ") + "]" : formatPitch(n.name);

// Tokens for one played bar of one line.
export function barTokens(song: Song, track: VoiceNote[], bar: number) {
  const start = song.boundaries[bar],
    end = song.boundaries[bar + 1];
  const notes: string[] = [];
  const words: string[] = [];
  let cursor = start;
  for (const n of track) {
    const finish = n.start + n.duration;
    if (finish <= start + eps || n.start >= end - eps) continue;
    if (n.start < start - eps) {
      notes.push("~/" + formatDuration(Math.min(finish, end) - start) + (finish > end + eps ? "~" : ""));
      cursor = Math.min(finish, end);
      continue;
    }
    if (n.start > cursor + eps) notes.push("r/" + formatDuration(n.start - cursor));
    notes.push(pitchToken(n) + "/" + formatDuration(Math.min(finish, end) - n.start) + (finish > end + eps ? "~" : ""));
    words.push(n.word.trim() ? n.word.trim().replace(/\s+/g, "‿") : "_");
    cursor = Math.min(finish, end);
  }
  if (end > cursor + eps) notes.push("r/" + formatDuration(end - cursor));
  return { notes, words };
}

export function meterAt(song: Song, bar: number) {
  return song.meters?.[bar] ?? song.meter;
}

export function dumpSong(song: Song, range?: [number, number]) {
  const names = voiceNames(song);
  const count = song.boundaries.length - 1;
  const [from, to] = range ?? [0, count - 1];
  const width = Math.max(...names.map((n) => n.length), 5) + 2;
  const out = [
    `# ${song.title}${song.composer ? " — " + song.composer.replace(/\s*\n\s*/g, " / ") : ""}`,
    `# song: ${song.id}  revision: ${song.revision}  key: ${keyName(song.key)}  bpm: ${song.bpm}  bars: ${count}`,
    `# voices: ${names.join(" | ")}`,
    song.writtenBars
      ? "# Played bars expand repeats and verses. Changesets address bars by their printed number and verse."
      : "# Bar numbers are played and printed numbers alike.",
    "# Tokens: E4/q note, r/h rest, F#4/e. dotted, [C4 E4]/q divisi, G4/q~ tied on, ~/q held from the last bar.",
    "# Words: one syllable per attack, _ for none.",
  ];
  for (let bar = Math.max(0, from); bar <= Math.min(count - 1, to); bar++) {
    const [beats, unit] = meterAt(song, bar);
    const key = song.keyChanges?.find((k) => k.bar === bar);
    const context = barContext(song, bar);
    out.push(
      "",
      [`bar ${bar + 1}`, context, `${beats}/${unit}`, key ? "key " + keyName(keyAt(song, bar)) : ""].filter(Boolean).join(" · "),
    );
    const lines: [string, VoiceNote[]][] = names.map((name, i) => [name, song.tracks[i]]);
    (song.backing ?? []).forEach((b, i) => lines.push([`${names[b.channel]} (split ${i + 1}, read-only)`, b.notes]));
    for (const [name, track] of lines) {
      const { notes, words } = barTokens(song, track, bar);
      out.push("  " + name.padEnd(width) + "notes  " + notes.join(" "));
      if (words.length) out.push("  " + "".padEnd(width) + "words  " + words.join(" "));
    }
  }
  return out.join("\n") + "\n";
}
