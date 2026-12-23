import { readSetting, writeSetting } from "../../../app/storage";
import { preference, singer } from "../../../app/auth";

export type Visit = { song: string; title: string; part: string; played: string };
export function visits(): Visit[] {
  try {
    const data: unknown = JSON.parse(readSetting(preference("practised")) ?? "[]");
    if (!Array.isArray(data)) return [];
    return data.filter(
      (v) =>
        v &&
        typeof v.song === "string" &&
        typeof v.title === "string" &&
        typeof v.part === "string" &&
        typeof v.played === "string" &&
        Number.isFinite(Date.parse(v.played)),
    );
  } catch {
    return [];
  }
}
export function rememberPractice(song: string, title: string, part: string) {
  if (!singer) return;
  const visit = { song, title, part, played: new Date().toISOString() };
  writeSetting(preference("practised"), JSON.stringify([visit, ...visits().filter((v) => v.song !== song)]));
}
