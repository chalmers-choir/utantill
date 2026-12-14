import { CheckCircle2, Info, TriangleAlert } from "lucide-react";
import type { Song } from "@utantill/core/music";
export function Checks({ song }: { song: Song }) {
  return (
    <div className="checks">
      {song.assets.map((a) => (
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
