import type { VoiceNote } from "@utantill/core/music";

export type Word = { text: string; start: number; end: number };
export type Phrase = { start: number; end: number; bar: number; words: Word[] };

// Scores store syllables on notes. Prefer breaths and punctuation, then
// break long uninterrupted passages at a bar or word boundary.
export function phrases(track: VoiceNote[]) {
  const lines: Phrase[] = [];
  let line: Phrase | undefined;
  let join = false;
  for (const note of track) {
    const syllable = note.word.trim();
    const hasText = !!syllable && syllable !== "_";
    const end = note.start + note.duration;
    if (line && !join) {
      const last = line.words.at(-1);
      if (
        note.start - line.end >= 0.75 ||
        (hasText &&
          last &&
          (/[.!?;:…]$/.test(last.text) ||
            (line.words.length >= 4 && last.text.endsWith(",")) ||
            line.words.length >= 9)) ||
        (note.bar - line.bar >= 4 && (hasText || !last))
      )
        line = undefined;
    }
    if (!line) {
      line = { start: note.start, end, bar: note.bar, words: [] };
      lines.push(line);
    }
    line.end = end;
    const prev = line.words.at(-1);
    if (prev && (join || !hasText)) {
      if (hasText) prev.text += syllable.replace(/-$/, "");
      prev.end = end;
    } else if (hasText) {
      line.words.push({ text: syllable.replace(/-$/, ""), start: note.start, end });
    }
    if (hasText) join = syllable.endsWith("-");
  }
  return lines;
}

export function cards(lines: Phrase[]) {
  return lines.flatMap(({ words, start, end }, i) => {
    if (!words.length) return [];
    const cut = Math.ceil(words.length / 2);
    const previous = lines[i - 1]?.words;
    if (words.length === 1 && !previous?.length) return [];
    return [
      {
        start,
        end,
        prompt: words.length === 1 ? previous! : words.slice(0, cut),
        answer: words.length === 1 ? words : words.slice(cut),
      },
    ];
  });
}

export const wordsText = (words: Word[]) => words.map((w) => w.text).join(" ");
