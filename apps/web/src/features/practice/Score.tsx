import {notation,signatureSteps,cMajor} from "@utantill/core/keySignature";
import { layoutScore } from "./engraving";
import { useMemo, useEffect, useRef, useState } from "react";
import { useTransportScroll } from "../../shared/ui/useTransportScroll";

import type { Practice } from "./engine";
import { accuracy, bias, signed } from "@utantill/core/take";

const bottom = [30, 30, 23, 18]; // E4, E4, E3, G2
const clefs = ["\ue050", "\ue050", "\ue052", "\ue062"];
const gap = 9;
const lineY = (step: number) => 18 - (step * gap) / 2;

const glyphs:Record<string,string>={"♭":"\ue260","♮":"\ue261","♯":"\ue262","𝄪":"\ue263","𝄫":"\ue264"}

function TimeSignature({ meter, x }: { meter: [number, number]; x: number }) {
  return (
    <g fontFamily="Bravura" fontSize="36" textAnchor="middle">
      {meter.map((value, i) => (
        <text key={i} x={x} y={i ? 9 : -9}>
          {Array.from(String(value), digit => String.fromCodePoint(0xe080 + Number(digit))).join("")}
        </text>
      ))}
    </g>
  );
}

function Note({
  extra,
  accidental,
  step,
  duration,
  word,
  x,
  ink,
  selected,
  hit,
  cents,
  onSeek,
  spacing,
}: {
  extra: {step:number;accidental:string}[];
  accidental: string;
  step: number;
  duration: number;
  word: string;
  x: number;
  ink: string;
  selected: boolean;
  hit?: boolean;
  cents?: number;
  onSeek: () => void;
  spacing: number;
}) {
  const y = lineY(step),
    down = step >= 4,
    sign = down ? 1 : -1;
  const stem = -sign * 5.3,
    tip = y + sign * 31;
  return (
    <g
      transform={`translate(${x} 0)`}
      fill={ink}
      onClick={onSeek}
      style={{ cursor: "pointer" }}
    >
      <rect
        x={-spacing / 4}
        width={spacing * 0.5}
        y={-38}
        height={90}
        fill="transparent"
      />
      {[-6, -4, -2, 10, 12]
        .filter((s) => (s < 0 ? step <= s : step >= s))
        .map((s) => (
          <path
            key={s}
            d={`M-9 ${lineY(s)}h18`}
            stroke={ink}
            strokeWidth="1.2"
          />
        ))}
      {extra.map((n,i) => (
        <text key={i} fontFamily="Bravura" fontSize="36" x="-5.5" y={lineY(n.step)}>{"\ue0a4"}</text>
      ))}
      {[{step,accidental},...extra].filter(n=>n.accidental).map((n,i)=>(
        <text key={i} x={-10-11*i} y={lineY(n.step)} fontFamily="Bravura" fontSize="36" textAnchor="end">{glyphs[n.accidental]}</text>
      ))}
      <text fontFamily="Bravura" fontSize="36" x="-5.5" y={y}>
        {duration >= 4 ? "\ue0a2" : duration >= 2 ? "\ue0a3" : "\ue0a4"}
      </text>
      {duration < 4 && (
        <path d={`M${stem} ${y}V${tip}`} stroke={ink} strokeWidth="1.25" />
      )}
      {duration < 1 && (
        <text fontFamily="Bravura" fontSize="36" x={stem - 0.6} y={tip}>
          {duration < 0.5
            ? down
              ? "\ue243"
              : "\ue242"
            : down
              ? "\ue241"
              : "\ue240"}
        </text>
      )}
      {[0.75, 1.5, 3, 6].includes(duration) && (
        <circle cx="11" cy={y - (step % 2 ? 0 : 4.5)} r="1.9" />
      )}
      <g className="lyrics" fontWeight={selected ? 600 : 400}>
        <text y={step <= -4 ? 60 : 50} textAnchor="middle">
          {word.replace("-", "")}
        </text>
        {word.endsWith("-") && (
          <text
            y={step <= -4 ? 60 : 50}
            x={(spacing * duration) / 2}
            textAnchor="middle"
          >
            -
          </text>
        )}
      </g>
      {hit !== undefined && (
        <text y="-34" textAnchor="middle" fontSize="12" fontWeight="650">
          {signed(cents ?? 0)}¢
        </text>
      )}
    </g>
  );
}

export function Score({ engine: e, selectPart }: {
  engine: Practice;
  selectPart: (index: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState([1100, 480]);
  useEffect(() => {
    const observer = new ResizeObserver(([r]) =>
      setSize([r.contentRect.width, r.contentRect.height]),
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const [w, h] = size;
  const scale = Math.min(1.23, h / 473, w < 600 ? 0.88 : 1.15);
  const width = w / scale,
    height = h / scale;
  const compact = w < 720;
  const label = compact ? 43 : 106;
  const key=e.song.key??cMajor
  const written=useMemo(()=>e.song.tracks.map(notation(key).staff),[e.song,key])
  const keyWidth=Math.abs(key.fifths)*10+(key.fifths?4:0)
  const initial = label + keyWidth + (compact ? 96 : 116);
  const spacing = compact
    ? 76
    : Math.max(75, Math.min(100, (width - initial) / 12));
  const pos = e.position;
  const { at, rests, meterChanges } = useMemo(
    () => layoutScore(e.song, spacing),
    [e.song, spacing],
  );
  // On portrait phones, start scrolling just past the fixed staff markings.
  const portrait = window.matchMedia("(max-width: 720px) and (orientation: portrait)").matches;
  const cursor =
    initial +
    Math.min(
      at(pos),
      spacing * (portrait ? 0.25 : 1.95),
      Math.max(0, width - initial - 1.65 * spacing),
    );
  const x = (beat: number) => cursor + at(beat) - at(pos);
  const row = (height - 29) / 4;
  const center = (i: number) => 24 + row * (i + 0.5) - 10;
  const left = label + keyWidth + 62;
  const { beats, bars, parts } = e;
  const staff = (i: number) =>
    e.song.voicing === "TTBB" ? (i < 2 ? 2 : 3) : i;
  const scroll = useTransportScroll(ref, pos, spacing * scale, beats, (b) =>
    e.seek(b),
  );
  const end = Math.min(width, x(beats));
  return (
    <div ref={ref} className="score">
      <svg
        {...scroll}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Rolling score. ${parts[e.part]}, measure ${e.measure + 1}`}
      >
        <defs>
          <clipPath id="rolling">
            <rect x={left} width={width - left} height={height} />
          </clipPath>
          <linearGradient id="fade">
            <stop stopColor="white" stopOpacity="0" />
            <stop offset="1" stopColor="white" />
          </linearGradient>
        </defs>
        <rect
          x={compact ? 4 : 12}
          y={center(e.part) - row / 2 + 10}
          rx="9"
          width={width - 6}
          height={row - 2}
          fill="#fff2e7"
        />
        {parts.map((p, i) => {
          const active = e.part === i;
          const ink = active ? "#cc4b1c" : "#292825";
          return (
            <g key={p} transform={`translate(0 ${center(i)})`} fill={ink}>
              <text
                x={compact ? 16 : 29}
                y="5"
                fontSize={compact ? 16 : 14}
                fontWeight={active ? 700 : 550}
                onClick={() => selectPart(i)}
                style={{ cursor: "pointer" }}
              >
                {compact ? p[0] + (p.split(" ")[1] ?? "") : p}
              </text>
              {[0, 1, 2, 3, 4].map((j) => (
                <line
                  key={j}
                  x1={label}
                  x2={end}
                  y1={lineY(2 * j)}
                  y2={lineY(2 * j)}
                  stroke={active ? "#cb9174" : "#98958f"}
                  strokeWidth=".85"
                />
              ))}
              <g fontFamily="Bravura" fontSize="36">
                <text x={label + 6} y={staff(i) === 3 ? -9 : 9}>
                  {clefs[staff(i)]}
                </text>
                {signatureSteps(key.fifths,staff(i)===3).map((step,j)=>(
                  <text key={j} x={label+37+j*10} y={lineY(step)}>{glyphs[key.fifths<0?"♭":"♯"]}</text>
                ))}
                <TimeSignature meter={e.song.meters?.[e.measure] ?? e.song.meter} x={label + keyWidth + 45} />
              </g>
            </g>
          );
        })}
        <path
          d={`M${label} ${center(0) - 18}V${center(3) + 18}`}
          stroke="#58544d"
        />
        <g clipPath="url(#rolling)">
          {Array.from({ length: bars + 1 }, (_, i) => {
            const change = meterChanges.has(e.song.boundaries[i]) && e.song.meters?.[i];
            const dx =
              x(e.song.boundaries[i]) - (change ? 34 : 0) -
              (i === bars ? 0 : Math.min(24, spacing * 0.32));
            return (
              <g key={i} transform={`translate(${dx} 0)`}>
                {change && parts.map((part, row) => (
                  <g key={part} transform={`translate(0 ${center(row)})`} fill="#292825">
                    <TimeSignature meter={change} x={17} />
                  </g>
                ))}
                {i < bars && (
                  <text
                    y="16"
                    x="1"
                    textAnchor="middle"
                    fontSize="12"
                    fill="#847f78"
                  >
                    {i + 1}
                  </text>
                )}
                {i > 0 && (
                  <path
                    d={`M0 ${center(0) - 18}V${center(3) + 18}`}
                    stroke="#696761"
                    strokeWidth={i === bars ? 4 : 1}
                  />
                )}
                {i === bars && (
                  <path
                    d={`M-6 ${center(0) - 18}V${center(3) + 18}`}
                    stroke="#292825"
                  />
                )}
              </g>
            );
          })}
          {parts.map((p, i) => (
            <g key={p} transform={`translate(0 ${center(i)})`}>
              {rests[i].map(({ start, duration, whole }) => {
                const dx = x(whole ? start + duration / 2 : start);
                if (dx < left - 30 || dx > width + 30) return null;
                return (
                  <text
                    key={"rest" + start}
                    x={dx}
                    y={whole ? -9 : 0}
                    fill={i === e.part ? "#c84a19" : "#252421"}
                    textAnchor="middle"
                    fontSize="36"
                    fontFamily="Bravura"
                    onClick={() => e.seek(start)}
                  >
                    {whole
                      ? "\ue4e3"
                      : duration >= 2
                        ? "\ue4e4"
                        : duration >= 1
                          ? "\ue4e5"
                          : duration >= 0.5
                            ? "\ue4e6"
                            : "\ue4e7"}
                  </text>
                );
              })}
              {e.song.tracks[i].map((n, index) => {
                if (x(n.start) < left - 40 || x(n.start) > width + 40)
                  return null;
                const symbol=written[i][index]
                const active = e.part === i;
                const scored =
                  active && e.scores[index] ? accuracy(e.scores[index]) : null;
                const hit = scored === null ? undefined : scored >= 85;
                const cents =
                  scored === null ? undefined : bias(e.scores[index]);
                return (
                  <Note
                    key={index}
                    extra={symbol.extra.map(v=>({step:v.line-bottom[staff(i)],accidental:v.accidental}))}
                    accidental={symbol.accidental}
                    step={symbol.line-bottom[staff(i)]}
                    duration={n.duration}
                    word={n.word}
                    x={x(n.start)}
                    spacing={
                      (at(n.start + n.duration) - at(n.start)) / n.duration
                    }
                    selected={active}
                    hit={hit}
                    cents={cents}
                    ink={
                      hit === undefined
                        ? active
                          ? "#c84a19"
                          : "#252421"
                        : hit
                          ? "#158264"
                          : (cents ?? 0) < 0
                            ? "#365eb1"
                            : "#b82c3d"
                    }
                    onSeek={() => e.seek(n.start)}
                  />
                );
              })}
            </g>
          ))}
        </g>
        <rect
          x={width - 40}
          width="40"
          height={height}
          fill="url(#fade)"
          pointerEvents="none"
        />
        <g
          transform={`translate(${cursor} 0)`}
          pointerEvents="none"
          fill="#ec602b"
        >
          <rect width="12" x="-6" y="14" height={height - 20} opacity=".09" />
          <path d={`M0 14V${height - 6}`} stroke="#ed602a" strokeWidth="2" />
          <path d="M-7 8Q-8 8 -7 10L0 19L7 10Q8 8 7 8Z" />
          <circle cy={height - 6} r="3" />
        </g>
      </svg>
    </div>
  );
}
