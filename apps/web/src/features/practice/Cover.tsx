import { memo } from "react";

export const Cover = memo(function Cover() {
  return (
    <svg
      className="cover"
      viewBox="0 0 160 160"
      role="img"
      aria-label="Sunrise over the mountains"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#ffb16e" />
          <stop offset="1" stopColor="#ffe4a7" />
        </linearGradient>
        <filter id="grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".71"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
        <path
          id="pine"
          d="M0 0l-1 -20 -7 3 6 -9 -5 2 6 -10 -4 2 5 -13 5 13 -4 -2 6 10 -5 -2 6 9 -7 -3Z"
        />
      </defs>
      <rect width="160" height="160" fill="url(#sky)" />
      <circle cx="99" cy="54" r="29" fill="#fff3c9" />
      <path
        fill="#ec8c51"
        d="M0 65L21 52 29 55 40 48 47 54 54 53 73 66 86 70 114 55 118 56 139 42 144 46 160 36V160H0Z"
      />
      <path
        fill="#d45932"
        d="M0 46L10 51 20 49 37 61 50 64 60 71 78 75 94 85 110 82 134 67 160 64V160H0Z"
      />
      <path
        fill="#ac3c21"
        d="M0 74L24 79 58 93 74 98 99 87 117 83 135 73 160 60V160H0Z"
      />
      <g fill="#772d20">
        {Array.from({ length: 68 }, (_, i) => (
          <use
            key={i}
            href="#pine"
            transform={`translate(${i * 2.5} ${134 - i * 0.74 + Math.sin(i) * 3}) scale(${0.19 + 0.25 * Math.cos(i * 374) ** 2})`}
          />
        ))}
        <path d="M0 130L160 78V160H0Z" />
      </g>
      <g fill="#381f1a">
        {Array.from({ length: 56 }, (_, i) => (
          <use
            key={i}
            href="#pine"
            transform={`translate(${i * 3} ${101 + i * 1.18 + Math.sin(i) * 3}) scale(${0.4 + 0.45 * Math.sin(i * 374) ** 2})`}
          />
        ))}
        <path d="M0 95Q85 123 160 157V160H0Z" />
        <use href="#pine" transform="translate(20 139) scale(1.9)" />
        <use href="#pine" transform="translate(38 136) scale(1.25)" />
      </g>
      <path
        stroke="#592516"
        strokeWidth="2"
        d="M29 34q7 -1 10 4 3 -7 11 -8M50 22q5 0 7 3 2 -4 7 -5M56 40q4 -1 6 3 2 -5 7 -6"
        fill="none"
      />
      <rect
        width="160"
        height="160"
        filter="url(#grain)"
        opacity=".29"
        style={{ mixBlendMode: "multiply" }}
      />
    </svg>
  );
});
