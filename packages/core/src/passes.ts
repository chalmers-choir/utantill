import type { Song } from "./music";

// The played song repeats written measures. `writtenBars` maps each played bar
// back to its written measure, whose printed label singers see on paper.
const writtenBar = (song: Song, bar: number) => song.writtenBars?.[bar] ?? bar;

export const printedLabel = (song: Song, written: number) => song.barLabels?.[written] ?? String(written + 1);

export const printedBar = (song: Song, bar: number) => printedLabel(song, writtenBar(song, bar));
