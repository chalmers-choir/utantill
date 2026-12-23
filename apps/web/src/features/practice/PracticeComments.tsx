import { useMemo } from "react";
import type { CommentAnchor } from "@utantill/core/api";
import { printedBar, printedLabel } from "@utantill/core/passes";
import type { Performance, PlayedNote } from "@utantill/core/score";
import { CommentsPanel, useComments, type CommentTarget } from "../comments";
import { noteKey, type Marks } from "./notation/Score";
import { practice } from "./session/session";

// Played bars and notes that carry open comments.
export function useMarks(song: Performance): { marks?: Marks; open: number } {
  const { comments } = useComments(song.id);
  return useMemo(() => {
    const open = comments.filter((c) => !c.resolved);
    if (!open.length) return { open: 0 };
    const measures = new Set<string>(),
      notes = new Set<string>();
    for (const { anchor: a } of open) {
      if (a.kind === "measure") measures.add(a.measure);
      if (a.kind === "note") notes.add(a.voice + ":" + a.note);
    }
    const written = song.writtenBars ?? [];
    const bars = new Set(written.flatMap((w, bar) => (measures.has(song.measureIds[w]) ? [bar] : [])));
    return { marks: { bars, notes }, open: open.length };
  }, [comments, song]);
}

const findNote = (song: Performance, voice: string, note: string) => {
  for (const track of song.tracks) for (const n of track) if (n.ref.voice === voice && n.ref.note === note) return n;
};

export function PracticeComments({
  song,
  part,
  picked,
  pick,
  onClose,
}: {
  song: Performance;
  part: number;
  picked?: PlayedNote;
  pick: (note?: PlayedNote) => void;
  onClose: () => void;
}) {
  const lineName = (voice?: string) => song.lines.find((l) => l.voice === voice)?.name ?? "";
  const noteLabel = (n: PlayedNote) =>
    `Note ${n.name}${n.word ? " “" + n.word + "”" : ""} · ${lineName(n.ref.voice)} · bar ${printedLabel(song, n.ref.m)}`;
  const bar = practice.measure;
  const measure = song.measureIds[song.writtenBars?.[bar] ?? bar];
  const line = song.lines[part];
  const targets: CommentTarget[] = [
    ...(picked
      ? [
          {
            label: noteLabel(picked),
            anchor: { kind: "note", voice: picked.ref.voice, note: picked.ref.note } as const,
          },
        ]
      : []),
    ...(line
      ? [
          {
            label: `Bar ${printedBar(song, bar)} · ${line.name}`,
            anchor: { kind: "measure", measure, voice: line.voice } as const,
          },
        ]
      : []),
    { label: `Bar ${printedBar(song, bar)} · all voices`, anchor: { kind: "measure", measure } },
    { label: "Whole song", anchor: { kind: "song" } },
  ];
  function describe(a: CommentAnchor) {
    if (a.kind === "song") return "Whole song";
    if (a.kind === "measure") {
      const m = song.measureIds.indexOf(a.measure);
      return `Bar ${m < 0 ? "?" : printedLabel(song, m)}${a.voice ? " · " + lineName(a.voice) : " · all voices"}`;
    }
    const n = findNote(song, a.voice, a.note);
    return n ? noteLabel(n) : "A note no longer in the score";
  }
  function open(a: CommentAnchor) {
    if (a.kind === "measure") {
      const m = song.measureIds.indexOf(a.measure);
      const played = song.writtenBars?.indexOf(m) ?? m;
      if (played >= 0) practice.seek(song.boundaries[played]);
    } else if (a.kind === "note") {
      const n = findNote(song, a.voice, a.note);
      if (n) {
        practice.seek(n.start);
        pick(n);
      }
    }
  }
  return (
    <CommentsPanel
      key={picked ? noteKey(picked) : ""}
      songId={song.id}
      targets={targets}
      initial={picked ? 0 : targets.length - 2}
      describe={describe}
      onOpen={open}
      onClose={onClose}
    />
  );
}
