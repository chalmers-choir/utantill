import { keyName } from "@utantill/core/keySignature";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Play } from "lucide-react";
import { Button } from "../../shared/ui/button";
import type { SongSummary } from "@utantill/core/api";
import { activeTimes, type Score } from "@utantill/core/score";

export function Back() {
  return (
    <Link className="back" to="/library">
      <ArrowLeft />
      Song library
    </Link>
  );
}
export type Summary = SongSummary;
export function SongInfo({ score: s }: { score: Score }) {
  const lines = s.parts.filter((p) => p.role === "voice").flatMap((p) => p.voices).length;
  const times = activeTimes(s);
  const mixed = times.some((t) => t.beats !== times[0].beats || t.unit !== times[0].unit);
  return (
    <div className="songInfo">
      <b>{s.title}</b>
      <p>
        {s.composer || "Unknown composer"} · {lines} {lines === 1 ? "line" : "lines"} · {keyName(s.measures[0].key!)} ·{" "}
        {mixed ? "Mixed meter" : times[0].beats + "/" + times[0].unit} · {s.measures.length} measures · {s.bpm} BPM
      </p>
    </div>
  );
}
// `part` is a vocal line name.
export function PracticeLink({ song, part }: { song: { id: string; title: string }; part?: string }) {
  return (
    <Button asChild>
      <Link
        to="/rehearse/$id"
        params={{ id: song.id }}
        search={{ part }}
        aria-label={`Rehearse ${song.title}`}
        title="Rehearse"
      >
        <Play size={16} />
        <span>Rehearse</span>
      </Link>
    </Button>
  );
}
