import { AudioLines, BookOpen, EyeOff, Layers, Mic, Repeat2, TextQuote, Timer, Hand } from "lucide-react";

export const modes = {
  score: { name: "Open score", icon: BookOpen, hint: "Sing along, mix the voices or record a take." },
  phrase: {
    name: "Phrase by phrase",
    icon: Repeat2,
    hint: "Pick a line and repeat it until it feels natural.",
  },
  follow: {
    name: "Follow my voice",
    icon: AudioLines,
    hint: "No tempo. The score waits for you to sing each note.",
  },
  slow: { name: "Slow build", icon: Timer, hint: "Fine-tune a passage, then work back up to speed." },
  rhythm: { name: "Tap the rhythm", icon: Hand, hint: "Tap each note against the metronome." },
  memory: { name: "Missing bars", icon: EyeOff, hint: "Sing through gaps in the score from memory." },
  cards: { name: "Finish the line", icon: Layers, hint: "Recall the missing words and check your answer." },
  concert: {
    name: "Concert",
    icon: TextQuote,
    hint: "Follow the lyrics with the choir, without sheet music.",
  },
  test: {
    name: "Concert test",
    icon: Mic,
    hint: "Sing your part unaided and see your pitch results at the end.",
  },
};

export type Mode = keyof typeof modes;
export const modeKeys = Object.keys(modes) as Mode[];
export const modeFor = (key?: string): Mode => modeKeys.find((m) => m === key) ?? "score";
