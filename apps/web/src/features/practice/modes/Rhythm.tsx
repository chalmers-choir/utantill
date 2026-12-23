import { useEffect, useState } from "react";
import { Hand, Play } from "lucide-react";
import { Button } from "../../../shared/ui/button";
import { practice as e } from "../session/session";
import { Score } from "../notation/Score";

export function Rhythm({ selectPart }: { selectPart: (part: number) => void }) {
  const track = e.song.tracks[e.part];
  const [hits, mark] = useState(() => new Set<number>());
  const [feedback, report] = useState("Tap once at the start of each note. You can also use Space.");
  function tap() {
    if (!e.running || !e.context) return;
    const time = e.context.currentTime - e.origin;
    const beat = e.clock.beat(Math.max(0, time));
    const next = track.findIndex((n) => n.start >= beat);
    const candidates = next < 0 ? [track.length - 1] : [next, next - 1];
    let closest = -1,
      error = Infinity;
    for (const i of candidates) {
      if (!track[i]) continue;
      const delta = time - e.clock.time(track[i].start);
      if (Math.abs(delta) < Math.abs(error)) {
        closest = i;
        error = delta;
      }
    }
    if (Math.abs(error) <= 0.14 && !hits.has(closest)) {
      mark((prev) => new Set(prev).add(closest));
      report(Math.abs(error) < 0.055 ? "On the beat" : error < 0 ? "Slightly early" : "Slightly late");
    } else report("Between notes");
  }
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (
        !e.running ||
        ev.code !== "Space" ||
        (ev.target !== document.body && !(ev.target as HTMLElement)?.closest(".tapPad"))
      )
        return;
      ev.preventDefault();
      if (!ev.repeat) tap();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <>
      <Score engine={e} selectPart={selectPart} locked />
      <div className="modeTools">
        <strong>
          {hits.size} / {track.length}
        </strong>
        {e.running ? (
          <>
            <span>{e.count ? "Count in · " + e.count : feedback}</span>
            <Button
              className="tapPad"
              onPointerDown={tap}
              onClick={(ev) => {
                if (!ev.detail) tap();
              }}
            >
              <Hand /> Tap
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                e.restart();
                report("Tap each note");
              }}
            >
              Stop
            </Button>
          </>
        ) : (
          <>
            <span>{e.position >= e.beats ? "Run complete" : feedback}</span>
            <Button
              onClick={() => {
                mark(new Set());
                report("Tap each note");
                e.restart();
                e.play(true);
              }}
            >
              <Play /> Start rhythm
            </Button>
          </>
        )}
      </div>
    </>
  );
}
