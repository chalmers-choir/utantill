import { clefNumber, lineOf, type PlacedMark } from "@utantill/core/score";
import { bottom, clefs, lineY, glyphs } from "./Symbols";

const codes: Record<string, number> = clefNumber;
export function clefAt(initial: number, marks: PlacedMark[] | undefined, beat: number) {
  if (marks)
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i];
      if (m.kind === "clef" && m.start <= beat + 1e-6) return codes[m.value] ?? initial;
    }
  return initial;
}

const articulations: Record<string, string> = {
  accent: "›",
  "strong-accent": "∧",
  staccato: "•",
  tenuto: "–",
  staccatissimo: "▾",
  "breath-mark": "ʼ",
};
export function Markings({
  marks,
  initial,
  x,
  left,
  right,
  show,
}: {
  marks?: PlacedMark[];
  initial: number;
  x: (t: number) => number;
  left: number;
  right: number;
  show?: (start: number) => boolean;
}) {
  return (
    <g pointerEvents="none" fontSize="13" textAnchor="middle">
      {marks?.map(({ start, duration, kind, value, pitch }, i) => {
        const a = x(start),
          b = x(start + duration);
        if (b < left - 160 || a > right + 60 || (show && !show(start))) return null;
        switch (kind) {
          case "words":
            return (
              <text key={i} x={a} y="-70" textAnchor="start" fontStyle="italic">
                {value}
              </text>
            );
          case "rehearsal":
            return (
              <g key={i} transform={`translate(${a - 18} -74)`}>
                <rect x="-10" y="-12" width="20" height="19" fill="none" stroke="currentColor" />
                <text fontWeight="bold" y={2}>
                  {value}
                </text>
              </g>
            );
          case "dynamic":
            return (
              <text key={i} x={a} y="45" fontSize="16" fontWeight="bold" fontStyle="italic">
                {value}
              </text>
            );
          case "articulation":
            if (value === "fermata")
              return (
                <g key={i} transform={`translate(${a} -36)`}>
                  <path d="M-9 0a9 9 0 0 1 18 0" stroke="currentColor" strokeWidth="2" fill="none" />
                  <circle cy="-2" r="2" />
                </g>
              );
            return (
              <text key={i} x={a + (value === "breath-mark" ? 16 : 0)} y="-32" fontSize="16">
                {articulations[value] ?? value}
              </text>
            );
          case "wedge": {
            if (!duration) return null;
            const [from, to] = value === "diminuendo" ? [b - 6, a + 18] : [a + 18, b - 6];
            return <path key={i} d={`M${to} 35L${from} 40L${to} 45`} stroke="currentColor" fill="none" />;
          }
          case "slur":
            return (
              duration > 0 && (
                <path key={i} d={`M${a} -28Q${(a + b) / 2} -56 ${b} -28`} stroke="currentColor" fill="none" />
              )
            );
          case "clef":
            return (
              <text key={i} fontFamily="Music" fontSize="30" x={a - 32} y={value === "bass" ? -9 : 9}>
                {clefs[codes[value]]}
              </text>
            );
          case "grace": {
            if (!pitch) return null;
            const y = lineY(lineOf(pitch) - bottom[clefAt(initial, marks, start)]);
            const prior = marks.slice(0, i).filter((m) => m.start === start && m.kind === "grace").length;
            return (
              <g key={i} transform={`translate(${a - 21 - 20 * prior} ${y})`} fontFamily="Music" fontSize="22">
                <text>{glyphs[["𝄫", "♭", "", "♯", "𝄪"][pitch.alter + 2]]}</text>
                <path d="M3 0v-19m-7 13l11 -7" stroke="currentColor" />
                <text x="6" y="-19">
                  
                </text>
              </g>
            );
          }
        }
      })}
    </g>
  );
}
