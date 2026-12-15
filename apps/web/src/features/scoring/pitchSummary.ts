import type { Report } from "@utantill/core/report";
import { empty, bias, deviation } from "@utantill/core/take";
import { tuned } from "@utantill/core/music";

export type Group = Report["groups"][number];
export function totals(groups: { total: Group["total"] }[]) {
  const total = { ...empty(), sharp: 0, flat: 0 };
  for (const { total: t } of groups) {
    total.heard += t.heard;
    total.points += t.points;
    total.signed += t.signed;
    total.absolute += t.absolute;
    total.sharp += t.sharp;
    total.flat += t.flat;
  }
  return total;
}

export function suggestions(groups: Group[]) {
  const candidates = groups.flatMap((group) => {
    const bars = new Map<number, Group["notes"]>();
    for (const entry of group.notes) {
      if (!entry.attempts) continue;
      const bar = entry.note.bar;
      if (!bars.has(bar)) bars.set(bar, []);
      bars.get(bar)!.push(entry);
    }
    return [...bars].flatMap(([bar, entries]) => {
      const score = totals(entries.map((e) => ({ total: e.score })));
      const misses = entries.reduce((sum, e) => sum + e.misses, 0);
      const attempts = entries.reduce((sum, e) => sum + e.attempts, 0);
      if (!misses || !score.heard || misses / attempts < 0.1) return [];
      const priority = ((100 - score.points / score.heard) * misses) / (attempts + 1);
      const direction =
        score.flat > score.heard * 0.6 && bias(score) < -15
          ? "flat"
          : score.sharp > score.heard * 0.6 && bias(score) > 15
            ? "sharp"
            : "variable";
      return [{ group, bar, priority, direction, offset: bias(score), distance: deviation(score) }];
    });
  });
  return candidates.sort((a, b) => b.priority - a.priority).slice(0, 3);
}

export function averageRoll(group: Group) {
  const targets = group.notes.map(({ note, score }, index) => ({
    at: note.start,
    end: note.start + note.duration,
    index,
    voice: note,
    score,
    boundary: group.boundaries[note.bar],
    midi: tuned(note),
  }));
  let low = Infinity,
    high = -Infinity;
  for (const p of targets) {
    const avg = p.midi + bias(p.score) / 100;
    low = Math.min(low, p.midi, avg);
    high = Math.max(high, p.midi, avg);
  }
  const bottom = Math.round(low) - 1;
  return { targets, trace: [], bottom, top: Math.max(bottom + 7, Math.round(high) + 1) };
}
