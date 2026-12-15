import { useState } from "react";
import { barAt, type Song } from "@utantill/core/music";
import { tempoLabel, type TempoChange } from "@utantill/core/tempo";
import { X } from "lucide-react";

export function TempoEditor({
  song,
  beat,
  apply,
  select,
}: {
  song: Song;
  beat: number;
  apply: (marks: TempoChange[]) => void;
  select: (beat: number) => void;
}) {
  const marks = song.tempos ?? [];
  const current = marks.find((m) => m.start === beat);
  const previous = marks.filter((m) => m.start < beat).at(-1);
  const base = previous?.bpm ?? song.bpm;
  const limit = marks.find((m) => m.start > beat)?.start ?? song.boundaries.at(-1)!;
  const remaining = limit - beat;
  const [length, setLength] = useState(current ? current.end - beat : Math.min(4, remaining));
  const [target, setTarget] = useState(current?.bpm ?? (base === 40 ? 52 : Math.max(40, base - 12)));
  const conflict = previous && previous.end > beat;
  const valid =
    Number.isInteger(target) &&
    target >= 40 &&
    target <= 160 &&
    length >= 0 &&
    length <= remaining + 1e-7 &&
    (!length || target !== base);
  return (
    <section>
      <h2>
        Tempo <small>All voices · ♩ = {base}</small>
      </h2>
      {conflict ? (
        <p>
          Inside a ramp.{" "}
          <button className="accent" onClick={() => select(previous.start)}>
            Edit its start
          </button>
        </p>
      ) : (
        <>
          <div className="toolLine">
            <button
              disabled={base === 40}
              aria-pressed={length > 0 && target < base}
              onClick={() => {
                setLength(length || Math.min(4, remaining));
                setTarget(Math.max(40, base - 12));
              }}
            >
              rit.
            </button>
            <button
              disabled={base === 160}
              aria-pressed={length > 0 && target > base}
              onClick={() => {
                setLength(length || Math.min(4, remaining));
                setTarget(Math.min(160, base + 12));
              }}
            >
              accel.
            </button>
            <button aria-pressed={!length} onClick={() => setLength(0)}>
              Instant
            </button>
            <button
              onClick={() => {
                setLength(0);
                setTarget(song.bpm);
              }}
            >
              a tempo
            </button>
          </div>
          <div className="toolLine">
            <label>
              Target BPM
              <input
                type="number"
                min={40}
                max={160}
                value={target || ""}
                onChange={(e) => setTarget(+e.target.value)}
              />
            </label>
            <label>
              Quarter beats
              <input
                type="number"
                min={0}
                max={remaining}
                step={0.25}
                value={+length.toFixed(6)}
                onChange={(e) => setLength(+e.target.value)}
              />
            </label>
            <button
              disabled={!valid}
              onClick={() =>
                apply(
                  [
                    ...marks.filter((m) => m !== current),
                    { start: beat, end: Math.min(limit, beat + length), bpm: target },
                  ].sort((a, b) => a.start - b.start),
                )
              }
            >
              {current ? "Update" : "Add"}
            </button>
          </div>
          {!valid && (
            <p>
              Choose 40–160 BPM and fit the change before the next mark or the end. A ramp needs a different
              target.
            </p>
          )}
        </>
      )}
      <div className="marks">
        {marks.map((m, i) => (
          <div className="row" key={m.start}>
            <button onClick={() => select(m.start)}>
              Bar {barAt(song, m.start) + 1} · {tempoLabel(song, i)}{" "}
              {m.end > m.start && " · " + +(m.end - m.start).toFixed(3) + " beats"}
            </button>
            <button aria-label="Remove tempo change" onClick={() => apply(marks.filter((t) => t !== m))}>
              <X />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
