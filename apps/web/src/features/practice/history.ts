import { preference, singer } from "../../app/auth";

export type Visit = { song: string; title: string; part: string; played: string };
export function visits(): Visit[] {
  try {
    return JSON.parse(localStorage[preference("practised")] ?? "[]");
  } catch {
    return [];
  }
}
export function rememberPractice(song: string, title: string, part: string) {
  if (!singer) return;
  const visit = { song, title, part, played: new Date().toISOString() };
  try {
    localStorage[preference("practised")] = JSON.stringify([
      visit,
      ...visits().filter((v) => v.song !== song),
    ]);
  } catch {
    /* Browser storage is optional for listening. */
  }
}
