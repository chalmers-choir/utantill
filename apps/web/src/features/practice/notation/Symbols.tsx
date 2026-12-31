import { signatureSteps } from "@utantill/core/keySignature";
import type { Span } from "./engraving";
import type { Written } from "@utantill/core/score";
import { signed } from "@utantill/core/take";
export const bottom = [30, 30, 23, 18]; // E4, E4, E3, G2
export const clefs = ["\ue050", "\ue050", "\ue052", "\ue062"];
const gap = 9;
export const lineY = (step: number) => 18 - (step * gap) / 2;

export const glyphs: Record<string, string> = {
  "♭": "\ue260",
  "♮": "\ue261",
  "♯": "\ue262",
  "𝄪": "\ue263",
  "𝄫": "\ue264",
};

export function TimeSignature({ meter, x, groups }: { groups?: number[]; meter: [number, number]; x: number }) {
  return (
    <g fontFamily="Music" fontSize="36" textAnchor="middle">
      {meter.map((value, i) =>
        !i && groups ? (
          <text key={i} fontFamily="serif" fontSize="14" fontWeight="bold" x={x} y="-5">
            {groups.join("+")}
          </text>
        ) : (
          <text key={i} x={x} y={i ? 9 : -9}>
            {Array.from(String(value), (digit) => String.fromCodePoint(0xe080 + Number(digit))).join("")}
          </text>
        ),
      )}
    </g>
  );
}

const beamY = -44;
export function RhythmSpan({ span, x }: { span: Span; x: (t: number) => number }) {
  const a = x(span.start),
    b = x(span.start + span.duration);
  if (span.kind === "beam")
    return (
      <path
        d={`M${a + 5} ${beamY + span.level * 7}H${b + 5 + (span.hook ?? 0) * 12}`}
        stroke="currentColor"
        strokeWidth={4}
        pointerEvents="none"
      />
    );
  const mid = (a + b) / 2;
  return (
    <g pointerEvents="none" transform="translate(0 -54)">
      {span.bracket && (
        <path d={`M${a - 9} 4v-5H${mid - 7} M${mid + 7} -1H${b + 9}v5`} fill="none" stroke="currentColor" />
      )}
      <text x={mid} y="3" textAnchor="middle" fontSize="13" fontStyle="italic" fontWeight="bold">
        {span.number}
      </text>
    </g>
  );
}

export function Note({
  written,
  beamed,
  ties,
  extend,
  lowerLyrics,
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
  tie,
  continuation,
}: {
  lowerLyrics?: boolean;
  extend?: boolean;
  ties?: number[];
  written?: Written;
  beamed?: boolean;
  extra: { step: number; accidental: string }[];
  accidental: string;
  step: number;
  duration: number;
  word: string;
  x: number;
  ink: string;
  selected: boolean;
  hit?: boolean;
  cents?: number;
  onSeek: (head: number) => void;
  spacing: number;
  tie?: boolean;
  continuation?: boolean;
}) {
  const value = written?.value ?? duration;
  const steps = [step, ...extra.map((e) => e.step)];
  const low = Math.min(...steps),
    high = Math.max(...steps);
  const head = value >= 4 ? "\ue0a2" : value >= 2 ? "\ue0a3" : "\ue0a4";
  const down = !beamed && low + high >= 8,
    sign = down ? 1 : -1;
  const stem = -sign * 5.3,
    tip = beamed ? beamY : lineY(down ? low : high) + sign * 31;
  // Walk out from the stem side, alternating heads in a stack of seconds.
  const heads = [{ step, accidental }, ...extra]
    .map((n, i) => ({ ...n, i, dx: 0, column: 0, dot: n.step }))
    .sort((a, b) => sign * (b.step - a.step));
  const columns: number[] = [];
  const spaces = new Set<number>();
  heads.forEach((n, i) => {
    const prev = heads[i - 1];
    if (prev && !prev.dx && Math.abs(prev.step - n.step) <= 1) n.dx = -sign * 10.5;
    if (n.accidental) {
      const free = columns.findIndex((s) => Math.abs(s - n.step) >= 7);
      n.column = free < 0 ? columns.length : free;
      columns[n.column] = n.step;
    }
    if (!(n.dot % 2)) n.dot -= sign;
    while (spaces.has(n.dot)) n.dot -= 2 * sign;
    spaces.add(n.dot);
  });
  const left = Math.min(...heads.map((n) => n.dx)),
    right = Math.max(...heads.map((n) => n.dx));
  const dots = written ? (written.dots ?? 0) : Number(dotted(duration));
  return (
    <g
      transform={`translate(${x} 0)`}
      fill={ink}
      onClick={(e) => {
        e.stopPropagation();
        onSeek(0);
      }}
      style={{ cursor: "pointer" }}
    >
      <rect x={-16} width={32} y={-38} height={90} fill="transparent" />
      {Array.from({ length: Math.ceil(Math.max(0, -low, high - 8) / 2) }, (_, i) => 2 * i + 2)
        .flatMap((d) => [-d, 8 + d])
        .filter((s) => (s < 0 ? low <= s : high >= s))
        .map((s) => (
          <path key={s} d={`M${left - 9} ${lineY(s)}H${right + 9}`} stroke={ink} strokeWidth="1.2" />
        ))}
      {heads.map((n) => (
        <g
          key={n.i}
          onClick={(e) => {
            e.stopPropagation();
            onSeek(n.i);
          }}
          fontFamily="Music"
          fontSize="36"
        >
          <text x={n.dx - 5.5} y={lineY(n.step)}>
            {head}
          </text>
          {!continuation && n.accidental && (
            <text x={left - 10 - 14 * n.column} y={lineY(n.step)} textAnchor="end">
              {glyphs[n.accidental]}
            </text>
          )}
          {Array.from({ length: dots }, (_, i) => (
            <circle key={i} cx={right + 11 + i * 5} cy={lineY(n.dot)} r="1.9" />
          ))}
          {(tie || ties?.includes(n.i)) && (
            <path
              d={`M${right + 8 + dots * 6} ${lineY(n.step) - sign * 3} Q${(spacing * duration) / 2} ${lineY(n.step) - sign * 12} ${spacing * duration - 9} ${lineY(n.step) - sign * 3}`}
              fill="none"
              stroke={ink}
              strokeWidth="1.3"
            />
          )}
        </g>
      ))}
      {value < 4 && <path d={`M${stem} ${lineY(down ? high : low)}V${tip}`} stroke={ink} strokeWidth="1.25" />}
      {!beamed && value < 1 && (
        <text fontFamily="Music" fontSize="36" x={stem - 0.6} y={tip}>
          {value < 0.25
            ? down
              ? "\ue245"
              : "\ue244"
            : value < 0.5
              ? down
                ? "\ue243"
                : "\ue242"
              : down
                ? "\ue241"
                : "\ue240"}
        </text>
      )}
      <g transform={lowerLyrics ? "translate(0 14)" : undefined} className="lyrics" fontWeight={selected ? 600 : 400}>
        <text y={low <= -4 ? 60 : 50} textAnchor="middle">
          {word.replace(/-$/, "")}
        </text>
        {extend && (
          <path d={`M${word.length * 3.5 + 4} ${low <= -4 ? 61 : 51}H${spacing * duration - 4}`} stroke={ink} />
        )}
        {word.endsWith("-") && (
          <text y={low <= -4 ? 60 : 50} x={(spacing * duration) / 2} textAnchor="middle">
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

export function Rest({ duration: elapsed, whole, written }: { duration: number; whole: boolean; written?: Written }) {
  const duration = written?.value ?? elapsed;
  return (
    <g fontSize="36" fontFamily="Music" textAnchor="middle">
      <text y={whole || duration >= 4 ? -9 : 0}>
        {whole || duration >= 4
          ? "\ue4e3"
          : duration >= 2
            ? "\ue4e4"
            : duration >= 1
              ? "\ue4e5"
              : duration >= 0.5
                ? "\ue4e6"
                : duration >= 0.25
                  ? "\ue4e7"
                  : "\ue4e8"}
      </text>
      {!whole &&
        Array.from({ length: written ? (written.dots ?? 0) : Number(dotted(duration)) }, (_, i) => (
          <circle key={i} cx={10 + i * 5} cy="-4.5" r="1.8" />
        ))}
    </g>
  );
}
const dotted = (duration: number) => [0.1875, 0.375, 0.75, 1.5, 3, 6].includes(duration);

export function Signature({
  fifths,
  cancel = 0,
  bass,
  x,
}: {
  fifths: number;
  cancel?: number;
  bass: boolean;
  x: number;
}) {
  return (
    <g fontFamily="Music" fontSize="36">
      {signatureSteps(fifths || cancel, bass).map((step, i) => (
        <text key={step} x={x + i * 11} y={lineY(step)}>
          {glyphs[cancel ? "♮" : fifths < 0 ? "♭" : "♯"]}
        </text>
      ))}
    </g>
  );
}
