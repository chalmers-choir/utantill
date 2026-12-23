import { useState } from "react";
import {
  absolute,
  quarters,
  setTempo,
  ticks,
  writtenStarts,
  type At,
  type Score,
  type TempoMark,
} from "@utantill/core/score";
import { X } from "lucide-react";

// Marks are written positions: a mark inside a repeat applies on every pass.
export function TempoEditor({
  score,
  at,
  edit,
  select,
}: {
  score: Score;
  at: At;
  edit: (change: (score: Score) => Score) => void;
  select: (at: At) => void;
}) {
  const starts = writtenStarts(score);
  const tick = (m: TempoMark | At) => absolute(score, m, starts);
  const here = tick(at);
  const marks = score.tempos;
  const current = marks.find((m) => tick(m) === here);
  const previous = marks.filter((m) => tick(m) < here).at(-1);
  const base = previous?.bpm ?? score.bpm;
  const limit = marks.find((m) => tick(m) > here);
  const remaining = quarters((limit ? tick(limit) : starts.at(-1)!) - here);
  const [length, setLength] = useState(current ? quarters(current.ramp ?? 0) : Math.min(4, remaining));
  const [target, setTarget] = useState(current?.bpm ?? (base === 40 ? 52 : Math.max(40, base - 12)));
  const conflict = previous && tick(previous) + (previous.ramp ?? 0) > here;
  const valid =
    Number.isInteger(target) &&
    target >= 40 &&
    target <= 160 &&
    length >= 0 &&
    length <= remaining + 1e-7 &&
    (!length || target !== base);
  const label = (m: TempoMark, i: number) => {
    const before = marks[i - 1]?.bpm ?? score.bpm;
    if (!m.ramp) return m.bpm === score.bpm && before !== m.bpm ? "a tempo" : "♩ = " + m.bpm;
    return (m.bpm < before ? "rit." : "accel.") + " → " + m.bpm;
  };
  return (
    <section>
      <h2>
        Tempo <small>All voices · ♩ = {base}</small>
      </h2>
      {conflict ? (
        <p>
          Inside a ramp.{" "}
          <button className="accent" onClick={() => select(previous)}>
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
                setTarget(score.bpm);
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
              onClick={() => edit((s) => setTempo(s, at, { bpm: target, ramp: ticks(length) }))}
            >
              {current ? "Update" : "Add"}
            </button>
          </div>
          {!valid && (
            <p>
              Choose 40–160 BPM and fit the change before the next mark or the end. A ramp needs a different target.
            </p>
          )}
        </>
      )}
      <div className="marks">
        {marks.map((m, i) => (
          <div className="row" key={m.m + "-" + m.offset}>
            <button onClick={() => select(m)}>
              Bar {score.measures[m.m].label} · {label(m, i)}
              {m.ramp ? " · " + +quarters(m.ramp).toFixed(3) + " beats" : ""}
            </button>
            <button aria-label="Remove tempo change" onClick={() => edit((s) => setTempo(s, m))}>
              <X />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
