import { CheckCircle2, Info, TriangleAlert } from "lucide-react";
import type { AssetCheck } from "@utantill/core/music";
import type { Decision, ImportOverrides } from "@utantill/core/api";
import type { Score } from "@utantill/core/score";

export function Checks({ assets }: { assets: AssetCheck[] }) {
  return (
    <div className="checks">
      {assets.map((a) => (
        <div key={a.file} className={"check " + a.status}>
          {a.status === "mismatch" ? (
            <TriangleAlert />
          ) : a.status === "matched" || a.status === "score" ? (
            <CheckCircle2 />
          ) : (
            <Info />
          )}
          <div>
            <b>{a.file}</b>
            <p>{a.detail}</p>
          </div>
          <span>
            {
              {
                matched: "Match",
                partial: "Partial check",
                unchecked: "Unverified",
                mismatch: "Mismatch",
                score: "Score",
              }[a.status]
            }
          </span>
        </div>
      ))}
    </div>
  );
}

// The importer's interpretations, warnings first. Decisions with options get a
// control when `change` is given; choosing one requests a new preview.
export function Decisions({
  decisions,
  score,
  overrides = {},
  change,
  disabled,
}: {
  decisions: Decision[];
  score?: Score;
  overrides?: ImportOverrides;
  change?: (key: string, value: string | undefined) => void;
  disabled?: boolean;
}) {
  if (!decisions.length) return null;
  const sorted = decisions.slice().sort((a, b) => Number(b.severity === "warning") - Number(a.severity === "warning"));
  const label = (m: number) => score?.measures[m]?.label ?? String(m + 1);
  return (
    <div className="checks decisions" aria-label="Import decisions">
      {sorted.map((d) => (
        <div key={d.key} className={"check " + (d.severity === "warning" ? "partial" : "matched")}>
          {d.severity === "warning" ? <TriangleAlert /> : <Info />}
          <div>
            <b>
              {d.summary}
              {d.measures && (
                <small>
                  {" "}
                  · bar {label(d.measures[0])}
                  {d.measures[1] !== d.measures[0] && "–" + label(d.measures[1])}
                </small>
              )}
            </b>
            {d.detail && <p>{d.detail}</p>}
          </div>
          {d.options?.length ? (
            <select
              aria-label={d.summary}
              disabled={disabled || !change}
              value={overrides[d.key] ?? d.value ?? ""}
              onChange={(e) => change?.(d.key, e.target.value === d.value ? undefined : e.target.value)}
            >
              {d.value === undefined && <option value="">Choose…</option>}
              {d.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <span>{d.rule}</span>
          )}
        </div>
      ))}
    </div>
  );
}
