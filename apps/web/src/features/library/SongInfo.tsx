import { keyName, cMajor } from "@utantill/core/keySignature";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Play } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { voiceNames, type Song } from "@utantill/core/music";

export function Back() {
  return (
    <Link className="back" to="/library">
      <ArrowLeft />
      Song library
    </Link>
  );
}
export type Summary = Omit<Song, "tracks" | "backing">;
export function SongInfo({ song: s }: { song: Summary }) {
  return (
    <div className="songInfo">
      <b>{s.title}</b>
      <p>
        {s.composer || "Unknown composer"} · {s.voices ? s.voices.length+" voices" : s.voicing ?? "SATB"} · {keyName(s.key ?? cMajor)} ·{" "}
        {s.meters ? "Mixed meter" : s.meter.join("/")} · {s.boundaries.length - 1} measures · {s.bpm} BPM
      </p>
    </div>
  );
}
export function PracticeLink({ song, part }: { song: Song | Summary; part?: number }) {
  return (
    <Button asChild>
      <Link
        to="/rehearse/$id"
        params={{ id: song.id }}
        search={{ part: part === undefined ? undefined : voiceNames(song)[part] }}
        aria-label={`Rehearse ${song.title}`}
        title="Rehearse"
      >
        <Play size={16} />
        <span>Rehearse</span>
      </Link>
    </Button>
  );
}
