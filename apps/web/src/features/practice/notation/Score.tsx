import { Markings, clefAt } from "./Markings";
import { barAt } from "@utantill/core/music";
import { keyAt, writtenStaff, signatureSteps } from "@utantill/core/keySignature";
import { layoutScore, visible } from "./engraving";
import { useMemo, useEffect, useRef, useState } from "react";
import { useTransportScroll } from "../../../shared/ui/useTransportScroll";

import type { Practice } from "../audio/engine";
import { accuracy, bias } from "@utantill/core/take";

import { RhythmSpan, bottom, clefs, lineY, glyphs, Signature, Note, Rest, TimeSignature } from "./Symbols";
import { playedAttack, type PlayedNote } from "@utantill/core/score";
import { tempoLabel } from "@utantill/core/tempo";

// Comment markers: played bars, and notes as "voice:note" written ids.
export type Marks = { bars: Set<number>; notes: Set<string> };
export const noteKey = (n: PlayedNote) => n.ref.voice + ":" + n.ref.note;

export function Score({
  engine: e,
  selectPart,
  hidden,
  locked,
  marks,
  picked,
  onPick,
}: {
  engine: Practice;
  hidden?: number;
  locked?: boolean;
  selectPart: (index: number) => void;
  marks?: Marks;
  // The selected note, as "voice:note" and played start.
  picked?: { key: string; start: number };
  onPick?: (part: number, note: PlayedNote) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState([1100, 480]);
  useEffect(() => {
    const observer = new ResizeObserver(([r]) => setSize([r.contentRect.width, r.contentRect.height]));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const [w, h] = size;
  const count = e.parts.length;
  const annotated = useMemo(() => e.song.marks?.some((row) => row.length), [e.song]);
  const minimum = annotated ? 184 : 140;
  const scale = Math.min(Math.max(0.72, h / (count * minimum + 70)), w < 600 ? 0.88 : 1.15);
  const width = w / scale,
    height = Math.max(h / scale, count * minimum + 70);
  const compact = w < 720;
  const label = compact ? 43 : 106;
  const key = keyAt(e.song, e.measure);
  const written = useMemo(() => e.song.tracks.map((track) => writtenStaff(e.song, track)), [e.song]);
  const keyWidth = Math.abs(key.fifths) * 10 + (key.fifths ? 4 : 0);
  const baseWidth = label + keyWidth + (compact ? 96 : 116);
  const spacing = compact ? 76 : Math.max(75, Math.min(100, (width - baseWidth) / 12));
  const pos = e.position;
  const { spans, at, rests, signatures, meterChanges, notes, inset } = useMemo(
    () => layoutScore(e.song, spacing),
    [e.song, spacing],
  );
  // On portrait phones, start scrolling just past the fixed staff markings.
  const portrait = window.matchMedia("(max-width: 720px) and (orientation: portrait)").matches;
  const initial = baseWidth + (inset.get(0) ?? 0);
  const cursor =
    initial + Math.min(at(pos), spacing * (portrait ? 0.25 : 1.95), Math.max(0, width - initial - 1.65 * spacing));
  const origin = cursor - at(pos);
  const x = (beat: number) => origin + at(beat);
  const row = Math.min(minimum + 16, (height - 70) / count);
  const center = (i: number) => (height - row * count) / 2 + row * (i + 0.5);
  const left = label + keyWidth + 62;
  const { beats, bars, parts } = e;
  const staff = (i: number, t = pos) => clefAt(e.song.clefs?.[i] ?? 0, e.song.marks?.[i], t);
  useEffect(() => {
    const node = ref.current!;
    node.scrollTop = Math.max(0, center(e.part) * scale - h / 2);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- predates the linter
  }, [e.part, h, scale, count]);
  const seek = (beat: number) => {
    if (!locked) e.seek(beat);
  };
  const scroll = useTransportScroll(ref, pos, locked ? 0 : spacing * scale, beats, seek);
  const masked = (start: number) => hidden !== undefined && barAt(e.song, start) % 2 === hidden;
  const end = Math.min(width, x(beats));
  const lines = (i: number) =>
    [0, 1, 2, 3, 4].map((j) => (
      <line
        key={j}
        x1={label}
        x2={end}
        y1={lineY(2 * j)}
        y2={lineY(2 * j)}
        stroke={e.part === i ? "#cb9174" : "#98958f"}
        strokeWidth=".85"
      />
    ));
  const highlight = (
    <rect
      x={compact ? 4 : 12}
      y={center(e.part) - row / 2 + 10}
      rx="9"
      width={width - 6}
      height={row - 2}
      fill="#fff2e7"
    />
  );
  // What stands before the first note of a bar: a new key, a new meter and room for accidentals.
  const barStart = (i: number) => {
    const beat = e.song.boundaries[i];
    const signature = signatures.get(beat);
    const change = meterChanges.has(beat) && e.song.meters?.[i];
    const heading = (signature?.width ?? 0) + (change ? 34 : 0);
    const line = x(beat) - heading - (inset.get(beat) ?? 0) - (i === bars ? 0 : Math.min(24, spacing * 0.32));
    return { signature, change, heading, line };
  };
  const symbols = (inHidden: boolean) =>
    parts.map((p, i) => (
      <g key={p} transform={`translate(0 ${center(i)})`}>
        <Markings
          marks={e.song.marks?.[i]}
          initial={e.song.clefs?.[i] ?? 0}
          x={x}
          left={left}
          right={width}
          show={(t) => masked(t) === inHidden}
        />
        {spans[i].map(
          (span, k) =>
            x(span.start + span.duration) > left &&
            x(span.start) < width &&
            masked(span.start) === inHidden && <RhythmSpan key={"span" + k} span={span} x={x} />,
        )}
        {visible(rests[i], x, left, width).map(({ start, duration, whole, written }) => {
          if (masked(start) !== inHidden) return null;
          const dx = x(whole ? start + duration / 2 : start);
          if (dx < left - 30 || dx > width + 30) return null;
          return (
            <g
              key={"rest" + start}
              transform={`translate(${dx} 0)`}
              fill={i === e.part ? "#c84a19" : "#252421"}
              onClick={() => seek(start)}
            >
              <Rest written={written} whole={whole} duration={duration} />
            </g>
          );
        })}
        {visible(notes[i], x, left, width).map((n) => {
          if ((hidden === n.bar % 2) !== inHidden) return null;
          const index = n.index;
          const symbol = written[i][index];
          const active = e.part === i;
          const scored = active && e.scores[index] ? accuracy(e.scores[index]) : null;
          const hit = scored === null ? undefined : scored >= 85;
          const cents = scored === null ? undefined : bias(e.scores[index]);
          const played = e.song.tracks[i][index];
          const id = played?.ref && noteKey(played);
          const step = symbol.line - bottom[staff(i, n.start)];
          return (
            <g key={n.start}>
              {id && marks?.notes.has(id) && !n.continuation && (
                <circle cx={x(n.start) + 4} cy={-34} r="3.5" fill="#2f6fb0" pointerEvents="none" />
              )}
              {id && picked?.key === id && picked.start === played.start && !n.continuation && (
                <rect
                  x={x(n.start) - 6}
                  y={lineY(step) - 9}
                  width="20"
                  height="18"
                  rx="5"
                  fill="none"
                  stroke="#2f6fb0"
                  strokeWidth="1.6"
                  pointerEvents="none"
                />
              )}
              <Note
                ties={n.ties}
                written={n.written}
                beamed={n.beamed}
                tie={n.tie}
                continuation={n.continuation}
                extra={symbol.extra.map((v) => ({
                  step: v.line - bottom[staff(i, n.start)],
                  accidental: v.accidental,
                }))}
                accidental={symbol.accidental}
                step={step}
                duration={n.duration}
                lowerLyrics={annotated}
                extend={n.extend}
                word={n.word}
                x={x(n.start)}
                spacing={(at(n.start + n.duration) - at(n.start)) / n.duration}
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
                onSeek={(head) => {
                  const attack = playedAttack(e.song.tracks[i], index, head);
                  seek(attack.start);
                  if (attack.ref) onPick?.(i, attack);
                }}
              />
            </g>
          );
        })}
      </g>
    ));
  return (
    <div ref={ref} className="score">
      <svg
        {...scroll}
        style={{ height: height * scale }}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Rolling score. ${parts[e.part]}, measure ${e.measure + 1}`}
      >
        <defs>
          <clipPath id="rolling">
            <rect x={left} width={width - left} height={height} />
          </clipPath>
          {hidden !== undefined && (
            <>
              <clipPath id="hidden">
                {Array.from({ length: bars }, (_, i) => {
                  if (i % 2 !== hidden) return null;
                  const { line, heading } = barStart(i);
                  const next = barStart(i + 1).line;
                  if (next < left || line > width) return null;
                  const from = line + heading + 1;
                  return <rect key={i} x={from} y="38" width={Math.max(0, next - from - 1)} height={height - 38} />;
                })}
              </clipPath>
              <filter
                id="blur"
                filterUnits="userSpaceOnUse"
                x={left - 40}
                y="0"
                width={width - left + 80}
                height={height}
              >
                <feGaussianBlur stdDeviation="7" />
              </filter>
            </>
          )}
          <linearGradient id="fade">
            <stop stopColor="white" stopOpacity="0" />
            <stop offset="1" stopColor="white" />
          </linearGradient>
        </defs>
        {highlight}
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
                {compact ? p[0] + (p.match(/\d+$/)?.[0] ?? "") : p.slice(0, 10)}
              </text>
              {lines(i)}
              <g fontFamily="Music" fontSize="36">
                <text x={label + 6} y={staff(i) === 3 ? -9 : 9}>
                  {clefs[staff(i)]}
                </text>
                {signatureSteps(key.fifths, staff(i) === 3).map((step, j) => (
                  <text key={j} x={label + 37 + j * 10} y={lineY(step)}>
                    {glyphs[key.fifths < 0 ? "♭" : "♯"]}
                  </text>
                ))}
                <TimeSignature
                  groups={e.song.groups?.[e.measure]}
                  meter={e.song.meters?.[e.measure] ?? e.song.meter}
                  x={label + keyWidth + 45}
                />
              </g>
            </g>
          );
        })}
        <path d={`M${label} ${center(0) - 18}V${center(count - 1) + 18}`} stroke="#58544d" />
        <g clipPath="url(#rolling)">
          {e.song.tempos?.map(
            (m, i, all) =>
              all[i + 1]?.start !== m.start &&
              x(m.end) >= left &&
              x(m.start) <= width && (
                <g key={m.start} transform={`translate(${Math.max(left, x(m.start))} 13)`} fill="#943a19">
                  <text fontSize="12" fontStyle="italic">
                    {tempoLabel(e.song, i)}
                  </text>
                  {m.end > m.start && (
                    <path
                      d={`M0 5H${x(m.end) - Math.max(left, x(m.start))}`}
                      stroke="currentColor"
                      strokeDasharray="3 3"
                    />
                  )}
                </g>
              ),
          )}
          {Array.from({ length: bars + 1 }, (_, i) => {
            const { signature, change, line: dx } = barStart(i);
            if (dx < left - 140 || dx > width + 40) return null;
            return (
              <g key={i} transform={`translate(${dx} 0)`}>
                {(change || signature) &&
                  parts.map((part, row) => (
                    <g key={part} transform={`translate(0 ${center(row)})`} fill="#292825">
                      {signature && <Signature {...signature} bass={staff(row) === 3} x={7} />}
                      {change && (
                        <TimeSignature groups={e.song.groups?.[i]} meter={change} x={17 + (signature?.width ?? 0)} />
                      )}
                    </g>
                  ))}
                {i < bars && (
                  <text y="33" x="1" textAnchor="middle" fontSize="12" fill="#847f78">
                    {e.song.barLabels?.[e.song.writtenBars?.[i] ?? i] || i + 1}
                  </text>
                )}
                {i < bars && marks?.bars.has(i) && (
                  <circle cx="12" cy="29" r="3.5" fill="#2f6fb0" pointerEvents="none">
                    <title>Bar has comments</title>
                  </circle>
                )}
                {i > 0 && (
                  <path
                    d={`M0 ${center(0) - 18}V${center(count - 1) + 18}`}
                    stroke="#696761"
                    strokeWidth={i === bars ? 4 : 1}
                  />
                )}
                {i === bars && <path d={`M-6 ${center(0) - 18}V${center(count - 1) + 18}`} stroke="#292825" />}
              </g>
            );
          })}
          {symbols(false)}
          {hidden !== undefined && (
            // Repaint the hidden bars over the sharp page, so that their blur moves with the music.
            <g clipPath="url(#hidden)" pointerEvents="none" aria-hidden="true">
              <g filter="url(#blur)">
                <rect x={left - 40} width={width - left + 80} height={height} fill="white" />
                {highlight}
                {parts.map((p, i) => (
                  <g key={p} transform={`translate(0 ${center(i)})`}>
                    {lines(i)}
                  </g>
                ))}
                {symbols(true)}
              </g>
            </g>
          )}
        </g>
        <rect x={width - 40} width="40" height={height} fill="url(#fade)" pointerEvents="none" />
        <g transform={`translate(${cursor} 0)`} pointerEvents="none" fill="#ec602b">
          <rect width="12" x="-6" y="32" height={height - 38} opacity=".09" />
          <path d={`M0 32V${height - 6}`} stroke="#ed602a" strokeWidth="2" />
          <path d="M-7 25Q-8 25 -7 27L0 36L7 27Q8 25 7 25Z" />
          <circle cy={height - 6} r="3" />
        </g>
      </svg>
    </div>
  );
}
