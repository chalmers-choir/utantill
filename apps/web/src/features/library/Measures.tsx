import { keyName, keys } from "@utantill/core/keySignature";
import {
  activeKeys,
  activeTimes,
  playOrder,
  setKey,
  setMarks,
  setTime,
  setVerseOverride,
  verseFor,
  type Measure,
  type Score,
  type TimeSignature,
} from "@utantill/core/score";

const meters = [
  "2/2",
  "3/2",
  "4/2",
  "2/4",
  "3/4",
  "4/4",
  "5/4",
  "6/4",
  "3/8",
  "5/8",
  "2+3/8",
  "3+2/8",
  "6/8",
  "7/8",
  "9/8",
  "12/8",
];
const jumps: [string, Measure["jump"]][] = [
  ["D.C.", { to: "start", until: "end" }],
  ["D.C. al Fine", { to: "start", until: "fine" }],
  ["D.C. al Coda", { to: "start", until: "coda" }],
  ["D.S.", { to: "segno", until: "end" }],
  ["D.S. al Fine", { to: "segno", until: "fine" }],
  ["D.S. al Coda", { to: "segno", until: "coda" }],
];
const flags = [
  ["segno", "Segno"],
  ["coda", "Coda"],
  ["toCoda", "To coda"],
  ["fine", "Fine"],
] as const;

// Form, signatures and verse choice of the selected written measure.
export function Measures({
  score,
  m,
  verses,
  edit,
}: {
  score: Score;
  m: number;
  verses: number[];
  edit: (change: (score: Score) => Score) => void;
}) {
  const measure = score.measures[m];
  const time = activeTimes(score)[m];
  const key = activeKeys(score)[m];
  const before = m ? { time: activeTimes(score)[m - 1], key: activeKeys(score)[m - 1] } : undefined;
  const meter = (t: TimeSignature) => (t.groups?.join("+") ?? t.beats) + "/" + t.unit;
  let passes: number[] = [];
  try {
    passes = [
      ...new Set(
        playOrder(score)
          .filter((p) => p.m === m)
          .map((p) => p.pass),
      ),
    ];
  } catch {
    // An unplayable form is reported when the edit is made.
  }
  const marks = (patch: Parameters<typeof setMarks>[2]) => edit((s) => setMarks(s, m, patch));
  return (
    <section className="measureProperties">
      <h2>
        Bar {measure.label} <small>written measure {m + 1}</small>
      </h2>
      <div className="toolLine">
        <label>
          Label
          <input
            key={m + ":" + measure.label}
            defaultValue={measure.label}
            maxLength={16}
            onBlur={(e) =>
              e.target.value.trim() && e.target.value !== measure.label && marks({ label: e.target.value.trim() })
            }
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </label>
        <label>
          Meter
          <select
            value={measure.time ? meter(time) : ""}
            onChange={(e) => {
              const [count, denominator] = e.target.value.split("/");
              const groups = count.split("+").map(Number),
                unit = Number(denominator),
                beats = groups.reduce((a, b) => a + b, 0);
              edit((s) =>
                setTime(
                  s,
                  m,
                  e.target.value
                    ? { beats, ...(groups.length > 1 ? { groups } : {}), unit: unit as TimeSignature["unit"] }
                    : undefined,
                ),
              );
            }}
          >
            {before && <option value="">Continue in {meter(before.time)}</option>}
            {[...new Set([...meters, meter(time)])].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Key from this bar
        <select
          aria-label="Key change"
          value={measure.key ? keyName(key) : ""}
          onChange={(e) =>
            edit((s) =>
              setKey(
                s,
                m,
                keys.find((k) => keyName(k) === e.target.value),
              ),
            )
          }
        >
          {before && <option value="">Continue in {keyName(before.key)}</option>}
          {keys.map((k) => (
            <option key={keyName(k)}>{keyName(k)}</option>
          ))}
        </select>
      </label>
      <div className="toolLine">
        <label className="flag">
          <input
            type="checkbox"
            checked={!!measure.repeatStart}
            onChange={(e) => marks({ repeatStart: e.target.checked })}
          />
          𝄆 Repeat from here
        </label>
        <label>
          𝄇 Repeat at end
          <select
            value={measure.repeatEnd ?? ""}
            onChange={(e) => marks({ repeatEnd: e.target.value ? +e.target.value : undefined })}
          >
            <option value="">None</option>
            {[2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n} passes
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="toolLine" role="group" aria-label="Volta ending">
        <small>Ending</small>
        {[1, 2, 3, 4].map((n) => (
          <label className="flag" key={n}>
            <input
              type="checkbox"
              checked={!!measure.ending?.includes(n)}
              onChange={(e) =>
                marks({
                  ending: e.target.checked
                    ? [...(measure.ending ?? []), n].sort()
                    : (measure.ending ?? []).filter((x) => x !== n),
                })
              }
            />
            {n}.
          </label>
        ))}
      </div>
      <div className="toolLine">
        {flags.map(([flag, text]) => (
          <label className="flag" key={flag}>
            <input type="checkbox" checked={!!measure[flag]} onChange={(e) => marks({ [flag]: e.target.checked })} />
            {text}
          </label>
        ))}
        <select
          aria-label="Jump at the end of this bar"
          value={jumps.find(([, j]) => JSON.stringify(j) === JSON.stringify(measure.jump))?.[0] ?? ""}
          onChange={(e) => marks({ jump: jumps.find(([text]) => text === e.target.value)?.[1] })}
        >
          <option value="">No jump</option>
          {jumps.map(([text]) => (
            <option key={text}>{text}</option>
          ))}
        </select>
      </div>
      {passes.length > 0 && (
        <div className="toolLine" aria-label="Verse per pass">
          {passes.map((pass) => (
            <label key={pass}>
              {passes.length > 1 ? "Pass " + pass + " sings" : "Sings"}
              <select
                value={verseFor(score, { m, pass })}
                onChange={(e) => edit((s) => setVerseOverride(s, m, pass, +e.target.value))}
              >
                {[...new Set([...verses, pass])]
                  .sort((a, b) => a - b)
                  .map((v) => (
                    <option key={v} value={v}>
                      Verse {v}
                      {v === pass ? "" : " (override)"}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
