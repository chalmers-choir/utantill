import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useTransportScroll } from "../../shared/ui/useTransportScroll";
import { noteName, notes } from "@utantill/core/music";
import { bias, signed, type pitchRoll } from "@utantill/core/take";

export const pitchColor = (c: number) =>
  Math.abs(c) <= 15 ? "#08775d" : c > 0 ? "#bf3241" : "#345ec2";

type Roll = ReturnType<typeof pitchRoll>;
type Props = {
  roll: Roll;
  averages?: boolean;
  position: number;
  duration: number;
  jump: (at: number) => void;
};
export function PitchRoll({ roll, position, duration, jump, averages }: Props) {
  const { targets, trace, bottom, top } = roll;
  const host = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(900);
  const [zoom, setZoom] = useState(0);
  const [hover, setHover] = useState<number>();
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize(Math.max(1, entry.contentRect.width)),
    );
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  const keys = width < 480 ? 44 : 56;
  const plotWidth = Math.max(1, width - keys);
  const span = Math.min(duration, Math.max(1, plotWidth / (128 * 1.5 ** zoom)));
  const left = Math.max(0, Math.min(duration - span, position - span * 0.32));
  const x = (t: number) => keys + (plotWidth * (t - left)) / span;
  const rows = top - bottom + 1;
  const step = Math.max(12, Math.min(40, (width < 480 ? 245 : 326) / rows));
  const header = 28,
    floor = header + step * rows;
  const y = (midi: number) => header + (top - midi + 0.5) * step;
  const active = targets.find((p) => p.at <= position && p.end > position);
  const visible = targets.filter((p) => p.at < left + span && p.end > left);
  const points = trace.filter(
    (p) => p.time >= left - 0.1 && p.time <= left + span + 0.1,
  );
  const atPixel = (px: number) =>
    Math.min(duration, Math.max(0, left + ((px - keys) * span) / plotWidth));
  const cursor = hover === undefined ? position : atPixel(hover);
  const closest = points.reduce<Roll["trace"][number] | undefined>(
    (best, p) =>
      Math.abs(p.time - cursor) <
      Math.min(0.06, best ? Math.abs(best.time - cursor) : Infinity)
        ? p
        : best,
    undefined,
  );
  const marker = x(position);
  const scroll = useTransportScroll(
    host,
    position,
    plotWidth / span,
    duration,
    jump,
  );
  return (
    <div className="pitchRoll" ref={host}>
      <svg
        {...scroll}
        width="100%"
        height={floor + 34}
        role="img"
        aria-label={averages?"Orange bars show targets. Colored lines show average sung pitch for each note.":"Piano roll. Orange bars show target pitches. The colored line shows your sung pitch on the same note scale."}
        onPointerMove={(ev) => {
          const px = ev.clientX - ev.currentTarget.getBoundingClientRect().left;
          setHover(ev.pointerType === "mouse" && px >= keys ? px : undefined);
        }}
        onPointerLeave={() => {
          scroll.onPointerLeave();
          setHover(undefined);
        }}
        onClick={(ev) => {
          const px = ev.clientX - ev.currentTarget.getBoundingClientRect().left;
          if (px >= keys) jump(atPixel(px));
        }}
      >
        <defs>
          <clipPath id="rollNotes">
            <rect x={keys} width={plotWidth} height={floor + 34} />
          </clipPath>
        </defs>
        <rect width={width} height={header} fill="#f8f7f4" />
        {Array.from({ length: rows }, (_, i) => {
          const midi = top - i,
            black = [1, 3, 6, 8, 10].includes(midi % 12);
          return (
            <g key={midi} transform={`translate(0 ${header + i * step})`}>
              <rect
                width={width}
                height={step}
                fill={black ? "#f5f4f1" : "#fff"}
              />
              <path d={`M0 0H${width}`} stroke="#ebe9e4" />
              <rect
                width={keys}
                height={step}
                fill={
                  Math.round(active?.midi ?? -1) === midi ? "#ffebd9" : "white"
                }
                stroke="#dfdcd6"
              />
              {black && (
                <rect
                  y="1"
                  x="-3"
                  width={keys - 4}
                  height={step - 2}
                  rx="3"
                  fill="#42403c"
                />
              )}
              <text
                x={black ? keys - 13 : keys - 7}
                y={step / 2}
                textAnchor="end"
                dominantBaseline="central"
                fontSize={Math.min(12, step * 0.8)}
                fontWeight={Math.round(active?.midi ?? -1) === midi ? 800 : 550}
                fill={
                  black
                    ? "white"
                    : Math.round(active?.midi ?? -1) === midi
                      ? "#b64114"
                      : "#544f49"
                }
              >
                {noteName(midi)}
              </text>
            </g>
          );
        })}
        <path d={`M0 ${floor}H${width}`} stroke="#e2dfd8" />
        <g clipPath="url(#rollNotes)">
          {visible.map((p) => {
            const n = p.voice ?? notes[p.index],
              w = x(p.end) - x(p.at),
              h = step * 0.58,
              bar = p.voice ? n.start === p.boundary : n.start % 4 === 0;
            const selected = p === active;
            return (
              <g key={p.at} transform={`translate(${x(p.at)} 0)`}>
                <path
                  d={`M0 ${bar ? 0 : header - 6}V${floor}`}
                  stroke={bar ? "#d3cfc7" : "#e6e3dd"}
                  strokeDasharray={bar ? "" : "3 4"}
                />
                {bar && w > 23 && (
                  <text
                    x="7"
                    y="18"
                    fontSize="12"
                    fontWeight="600"
                    fill="#716b62"
                  >
                    {(p.voice?.bar ?? n.start / 4) + 1}
                  </text>
                )}
                {!averages && p.voice?.extra?.map((pitch, index) => (
                  <rect key={index} x={Math.min(2, w * 0.1)} y={y(pitch.midi) - h / 2}
                    width={Math.max(1, w - 4)} height={h} rx={Math.min(6, h / 3)}
                    fill={selected ? "#ffc38c" : "#ffdfbf"}
                    stroke={selected ? "#d6541f" : "#eaa368"} />
                ))}
                <rect
                  x={Math.min(2, w * 0.1)}
                  y={y(p.midi) - h / 2}
                  width={Math.max(1, w - 4)}
                  height={h}
                  rx={Math.min(6, h / 3)}
                  fill={selected ? "#ffc38c" : "#ffdfbf"}
                  stroke={selected ? "#d6541f" : "#eaa368"}
                />
                {w > 10 && (
                  <path
                    d={`M5 ${y(p.midi)}H${w - 5}`}
                    stroke="#ce632d"
                    strokeDasharray="4 3"
                  />
                )}
                {averages && p.score.heard>0 && (
                  <path d={`M2 ${y(p.midi+bias(p.score)/100)}h${Math.max(1,w-4)}`} stroke={pitchColor(bias(p.score))} strokeWidth="3.5" strokeLinecap="round">
                    <title>{p.voice?.name} · {signed(bias(p.score))}¢</title>
                  </path>
                )}
                {w > 24 && (
                  <text
                    x={w / 2}
                    y={floor + 22}
                    textAnchor="middle"
                    fontFamily="Source Serif 4 Variable"
                    fontSize={Math.min(16, (w - 2) / (0.54 * n.word.length))}
                    fontWeight={selected ? 650 : 450}
                    fill={selected ? "#c44818" : "#565049"}
                  >
                    {n.word}
                  </text>
                )}
              </g>
            );
          })}
          {points.map((p, i) => {
            const prev = points[i - 1],
              next = points[i + 1];
            const linked = prev && p.time - prev.time < 0.09;
            if (linked)
              return (
                <line
                  key={p.time}
                  x1={x(prev.time)}
                  x2={x(p.time)}
                  y1={y(prev.midi)}
                  y2={y(p.midi)}
                  stroke={pitchColor(p.cents)}
                  strokeWidth="2.7"
                  strokeLinecap="round"
                />
              );
            if (!next || next.time - p.time >= 0.09)
              return (
                <circle
                  key={p.time}
                  cx={x(p.time)}
                  cy={y(p.midi)}
                  r="2"
                  fill={pitchColor(p.cents)}
                />
              );
          })}
          <path d={`M${marker} 12V${floor}`} stroke="#d45124" strokeWidth="2" />
          {hover !== undefined && (
            <path
              d={`M${hover} ${header}V${floor}`}
              stroke="#827871"
              strokeDasharray="3 3"
            />
          )}
          {closest && (
            <circle
              cx={x(closest.time)}
              cy={y(closest.midi)}
              r={5}
              stroke="white"
              strokeWidth="2"
              fill={pitchColor(closest.cents)}
            />
          )}
          {closest && hover !== undefined && (
            <g
              transform={`translate(${Math.max(keys, Math.min(width - 110, hover - 55))} 1)`}
            >
              <rect width="110" height="25" fill="#302d29" rx="5" />
              <text
                x="55"
                y="17"
                fontSize="12"
                textAnchor="middle"
                fill="white"
              >
                {noteName(closest.midi)} · {signed(closest.cents)}¢
              </text>
            </g>
          )}
        </g>
        <path d={`M${marker - 5} 7h10l-5 8Z`} fill="#d45124" />
      </svg>
      <div className="rollKey">
        <span className="targetSample">Target</span>
        {(averages || trace.length > 0) && (
          <>
            <span style={{ color: pitchColor(0) }}>In tune</span>
            <span style={{ color: pitchColor(20) }}>Sharp</span>
            <span style={{ color: pitchColor(-20) }}>Flat</span>
          </>
        )}
        <div>
          <button
            aria-label="Zoom out"
            disabled={zoom <= -2 || span === duration}
            onClick={() => setZoom(zoom - 1)}
          >
            <Minus />
          </button>
          <button
            aria-label="Zoom in"
            disabled={zoom >= 3 || span <= 1}
            onClick={() => setZoom(zoom + 1)}
          >
            <Plus />
          </button>
        </div>
      </div>
    </div>
  );
}
