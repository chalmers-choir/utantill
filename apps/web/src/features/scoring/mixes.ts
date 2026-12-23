import { men, parts } from "@utantill/core/music";
import type { Report } from "@utantill/core/report";

type Row = Report["recordings"][number];
export type Mix = {
  key: string;
  title: string;
  bpm: number;
  beat: number;
  revision: number;
  duration: number;
  tracks: Row[];
};

export function findMixes(rows: Row[], local: ReadonlySet<IDBValidKey>, song?: string) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (!row.mix || !local.has(row.id) || (song && row.song !== song)) continue;
    const { revision, bpm, beat } = row.mix;
    const key = JSON.stringify([row.song, revision, bpm, beat]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  const mixes: Mix[] = [];
  for (const [key, group] of groups) {
    const names = group[0].mix?.voices ?? (men.some((name) => name === group[0].part) ? men : parts);
    const voices = names.map((name) => group.filter((row) => row.part === name));
    if (voices.some((takes) => !takes.length)) continue;

    // A scored 0% beats an unscored take. Keep ties in newest-first report order.
    const best = voices.map((takes) => {
      const score = takes.reduce((max, row) => Math.max(max, row.accuracy ?? -1), -1);
      return takes.filter((row) => (row.accuracy ?? -1) === score);
    });
    // Break ties by maximizing the passage all four voices can sing together.
    const duration = Math.min(...best.map((takes) => takes.reduce((max, row) => Math.max(max, row.mix!.duration), 0)));
    const tracks = best.map((takes) => takes.find((row) => row.mix!.duration >= duration)!);
    mixes.push({ key, title: group[0].title, ...group[0].mix!, duration, tracks });
  }
  return mixes;
}

export function playMix(ctx: AudioContext, buffers: AudioBuffer[], at: number, duration: number) {
  const gain = ctx.createGain();
  gain.gain.value = 1 / buffers.length;
  gain.connect(ctx.destination);
  const sources = buffers.map((buffer) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    return source;
  });
  const start = ctx.currentTime + 0.04;
  for (const source of sources) source.start(start, at, duration - at);
  return {
    start,
    stop() {
      for (const source of sources) source.stop();
      gain.disconnect();
    },
  };
}
