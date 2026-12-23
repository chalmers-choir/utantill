import { signatureSteps } from "@utantill/core/keySignature";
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

export function TimeSignature({ meter, x }: { meter: [number, number]; x: number }) {
  return (
    <g fontFamily="Bravura" fontSize="36" textAnchor="middle">
      {meter.map((value, i) => (
        <text key={i} x={x} y={i ? 9 : -9}>
          {Array.from(String(value), (digit) => String.fromCodePoint(0xe080 + Number(digit))).join("")}
        </text>
      ))}
    </g>
  );
}

export function Note({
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
  onSeek: () => void;
  spacing: number;
  tie?: boolean;
  continuation?: boolean;
}) {
  const steps = [step, ...extra.map((e) => e.step)];
  const low = Math.min(...steps),
    high = Math.max(...steps);
  const head = duration >= 4 ? "\ue0a2" : duration >= 2 ? "\ue0a3" : "\ue0a4";
  const y = lineY(step),
    down = low + high >= 8,
    sign = down ? 1 : -1;
  const stem = -sign * 5.3,
    tip = lineY(down ? low : high) + sign * 31;
  return (
    <g transform={`translate(${x} 0)`} fill={ink} onClick={onSeek} style={{ cursor: "pointer" }}>
      <rect x={-16} width={32} y={-38} height={90} fill="transparent" />
      {Array.from({ length: Math.ceil(Math.max(0, -low, high - 8) / 2) }, (_, i) => 2 * i + 2)
        .flatMap((d) => [-d, 8 + d])
        .filter((s) => (s < 0 ? low <= s : high >= s))
        .map((s) => (
          <path key={s} d={`M-9 ${lineY(s)}h18`} stroke={ink} strokeWidth="1.2" />
        ))}
      {extra.map((n, i) => (
        <text
          key={i}
          fontFamily="Bravura"
          fontSize="36"
          x={Math.abs(n.step - step) === 1 ? (down ? -16 : 5) : -5.5}
          y={lineY(n.step)}
        >
          {head}
        </text>
      ))}
      {!continuation &&
        [{ step, accidental }, ...extra]
          .filter((n) => n.accidental)
          .map((n, i) => (
            <text
              key={i}
              x={-10 - 14 * i - (down && extra.some((e) => Math.abs(e.step - step) === 1) ? 11 : 0)}
              y={lineY(n.step)}
              fontFamily="Bravura"
              fontSize="36"
              textAnchor="end"
            >
              {glyphs[n.accidental]}
            </text>
          ))}
      <text fontFamily="Bravura" fontSize="36" x="-5.5" y={y}>
        {head}
      </text>
      {duration < 4 && <path d={`M${stem} ${lineY(down ? high : low)}V${tip}`} stroke={ink} strokeWidth="1.25" />}
      {duration < 1 && (
        <text fontFamily="Bravura" fontSize="36" x={stem - 0.6} y={tip}>
          {duration < 0.25
            ? down
              ? "\ue245"
              : "\ue244"
            : duration < 0.5
              ? down
                ? "\ue243"
                : "\ue242"
              : down
                ? "\ue241"
                : "\ue240"}
        </text>
      )}
      {dotted(duration) && <circle cx="11" cy={y - (step % 2 ? 0 : 4.5)} r="1.9" />}
      {tie && (
        <path
          d={`M7 ${y - sign * 4}q${(spacing * duration - 14) / 2} ${-sign * 13} ${spacing * duration - 14} 0`}
          fill="none"
          stroke={ink}
          strokeWidth="1.3"
        />
      )}
      <g className="lyrics" fontWeight={selected ? 600 : 400}>
        <text y={low <= -4 ? 60 : 50} textAnchor="middle">
          {word.replace(/-$/, "")}
        </text>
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

export function Rest({ duration, whole }: { duration: number; whole: boolean }) {
  return (
    <g fontSize="36" fontFamily="Bravura" textAnchor="middle">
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
      {!whole && dotted(duration) && <circle cx="10" cy="-4.5" r="1.8" />}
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
    <g fontFamily="Bravura" fontSize="36">
      {signatureSteps(fifths || cancel, bass).map((step, i) => (
        <text key={step} x={x + i * 11} y={lineY(step)}>
          {glyphs[cancel ? "♮" : fifths < 0 ? "♭" : "♯"]}
        </text>
      ))}
    </g>
  );
}
