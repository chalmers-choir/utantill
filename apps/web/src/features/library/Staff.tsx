import { useEffect, useMemo, useRef } from "react";
import { notation, signatureSteps } from "@utantill/core/keySignature";
import { clefFor } from "@utantill/core/edit";
import { barAt, type Song } from "@utantill/core/music";
import { tempoLabel } from "@utantill/core/tempo";
import { bottom, clefs, glyphs, lineY, Note, Rest, TimeSignature } from "../practice/Symbols";
import { layoutScore } from "../practice/engraving";

type Props = { song: Song; part: number; beat: number; playing?: number; select: (beat: number) => void };

export function Staff({ song, part, beat, playing, select }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const track = song.tracks[part];
  const clef = clefFor(song, part);
  const key = song.key;
  const written = useMemo(() => notation(key).staff(track), [key, track]);
  const { at, rests, notes, inset } = useMemo(
    () => layoutScore({ ...song, tracks: [track] }, 78),
    [song, track],
  );
  const pos = playing ?? beat;
  const bar = barAt(song, pos);
  const first = Math.max(0, bar - 1);
  const last = Math.min(song.boundaries.length - 1, bar + 3);
  const start = song.boundaries[first],
    end = song.boundaries[last];
  const x = (t: number) => 42 + (inset.get(start) ?? 0) + at(t) - at(start);
  const width = x(end) + 12;
  const cursor = x(pos);
  const sig = 76 + Math.abs(key.fifths) * 11;

  useEffect(() => {
    const el = host.current!;
    if (cursor < el.scrollLeft + 35 || cursor > el.scrollLeft + el.clientWidth - 45 || playing === undefined)
      el.scrollLeft = Math.max(0, cursor - el.clientWidth * 0.32);
  }, [cursor, playing, first]);
  return (
    <div className="staffView">
      <svg width={sig} height="204" aria-hidden="true">
        <g transform="translate(0 102)">
          {[0, 2, 4, 6, 8].map((step) => (
            <path key={step} d={`M8 ${lineY(step)}H${sig}`} stroke="#97968f" />
          ))}
          <g fontFamily="Bravura" fontSize="36">
            <text x="12" y={clef === 3 ? -9 : 9}>
              {clefs[clef]}
            </text>
            {signatureSteps(key.fifths, clef === 3).map((step, i) => (
              <text key={step} x={43 + i * 11} y={lineY(step)}>
                {glyphs[key.fifths < 0 ? "♭" : "♯"]}
              </text>
            ))}
            <TimeSignature meter={song.meters?.[bar] ?? song.meter} x={sig - 16} />
          </g>
        </g>
      </svg>
      <div ref={host}>
        <svg width={width} height="204" aria-label="Editable staff">
          {song.boundaries.slice(first, last).map((t, i) => {
            const next = song.boundaries[first + i + 1];
            const left = x(t) - 26 - (inset.get(t) ?? 0);
            return (
              <g key={t} onClick={() => select(t)} style={{ cursor: "pointer" }}>
                <rect
                  x={left}
                  y="0"
                  width={x(next) - 26 - (inset.get(next) ?? 0) - left}
                  height="200"
                  fill={first + i === bar ? "#faf9f6" : "white"}
                />
                <path d={`M${left} 84v36`} stroke="#716f6a" />
                <text x={left + 4} y="21" fontSize="12" fill="#686763">
                  {first + i + 1}
                </text>
                {song.meters && (
                  <text x={left + 4} y="39" fontSize="11">
                    {song.meters[first + i].join("/")}
                  </text>
                )}
              </g>
            );
          })}
          {[0, 2, 4, 6, 8].map((step) => (
            <path
              key={step}
              d={`M0 ${102 + lineY(step)}H${width - 6}`}
              stroke="#97968f"
              pointerEvents="none"
            />
          ))}
          <path d={`M${width - 6} 84v36`} stroke="#716f6a" />
          {song.tempos?.map(
            (m, i) =>
              m.end >= start &&
              m.start < end && (
                <g
                  key={m.start}
                  transform={`translate(${x(m.start)} 40)`}
                  fill="#ac441d"
                  style={{ cursor: "pointer" }}
                  onClick={() => select(m.start)}
                >
                  <text fontStyle="italic" fontSize="13">
                    {tempoLabel(song, i)}
                  </text>
                  <path d={`M0 6H${x(m.end) - x(m.start)}`} stroke="#ac441d" strokeDasharray="4 3" />
                </g>
              ),
          )}
          <rect
            x={cursor - 22}
            y="54"
            width="44"
            height="138"
            rx="5"
            fill="#f9dcc6"
            opacity=".75"
            pointerEvents="none"
          />
          <g transform="translate(0 102)">
            {rests[0].map(
              (r) =>
                r.start >= start &&
                r.start < end && (
                  <g
                    key={r.start}
                    transform={`translate(${x(r.start)} 0)`}
                    onClick={() => select(r.start)}
                    style={{ cursor: "pointer" }}
                  >
                    <rect x="-16" y="-34" width="32" height="85" fill="transparent" />
                    <g fill={beat === r.start ? "#b84014" : "#666"}>
                      <Rest whole={r.whole} duration={r.duration} />
                    </g>
                    <text y="83" fontSize="11" textAnchor="middle">
                      Rest
                    </text>
                  </g>
                ),
            )}
            {notes[0].map((n) => {
              if (n.start < start || n.start >= end) return null;
              const s = written[n.index];
              const attack = track[n.index];
              const active = attack.start === beat;
              const dx = x(n.start);
              return (
                <g key={n.start} onClick={() => select(attack.start)} style={{ cursor: "pointer" }}>
                  <Note
                    tie={n.tie}
                    continuation={n.continuation}
                    selected={active}
                    step={s.line - bottom[clef]}
                    accidental={s.accidental}
                    extra={s.extra.map((p) => ({ step: p.line - bottom[clef], accidental: p.accidental }))}
                    x={dx}
                    duration={n.duration}
                    word={n.word}
                    ink={active ? "#b84014" : "#212323"}
                    onSeek={() => {}}
                    spacing={(x(n.start + n.duration) - dx) / n.duration}
                  />
                  <text x={dx} y="83" fontSize="11" textAnchor="middle" fill={active ? "#b84014" : "#686763"}>
                    {s.name}
                    {attack.cents ? " " + attack.cents + "¢" : ""}
                  </text>
                </g>
              );
            })}
          </g>
          {playing !== undefined && (
            <path d={`M${cursor} 52V195`} stroke="#d45124" strokeWidth="2" pointerEvents="none" />
          )}
        </svg>
      </div>
    </div>
  );
}
