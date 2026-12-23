import type { ReactNode } from "react";
import { SlidersVertical, Volume2, VolumeX } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { Link } from "@tanstack/react-router";
import { modes, type Mode } from "./modes/modes";
import { Range, Popup } from "./Controls";
import { practice } from "./session/session";

export function Title({
  selectPart,
  mode,
  children,
}: {
  selectPart: (index: number) => void;
  mode: Mode;
  children?: ReactNode;
}) {
  const Icon = modes[mode].icon;
  const mixer = !["test", "follow", "rhythm", "cards"].includes(mode);
  return (
    <section className="piece">
      <Link
        className="modeBack"
        to="/rehearse/$id"
        params={{ id: practice.song.id }}
        search={{ part: practice.parts[practice.part] }}
        title="Change rehearsal mode"
        aria-label="Change rehearsal mode"
      >
        <Icon />
      </Link>
      <div className="description">
        <h1>{practice.song.title}</h1>
        <Link
          className="changeMode"
          to="/rehearse/$id"
          params={{ id: practice.song.id }}
          search={{ part: practice.parts[practice.part] }}
        >
          {modes[mode].name} · Change mode
        </Link>
      </div>
      <div className="partControls">
        {practice.parts.length > 4 ? (
          <select
            className="voicePicker"
            aria-label="Your voice part"
            value={practice.part}
            onChange={(e) => selectPart(+e.target.value)}
          >
            {practice.parts.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <div className="parts" role="group" aria-label="Your voice part">
            {practice.parts.map((name, i) => (
              <button key={name} aria-pressed={i === practice.part} onClick={() => selectPart(i)}>
                {name}
              </button>
            ))}
          </div>
        )}
        {mixer && (
          <Popup
            title="Voice mixer"
            button={
              <Button variant="outline" className="mixer" aria-label="Mixer">
                <SlidersVertical size={17} />
                <span>Mixer</span>
              </Button>
            }
          >
            {practice.parts.map((p, i) => (
              <div key={p} className="mixRow">
                <button
                  aria-label={practice.levels[i] ? "Mute " + p : "Unmute " + p}
                  onClick={() => {
                    practice.levels[i] = practice.levels[i] ? 0 : 0.65;
                    practice.mix();
                  }}
                >
                  {practice.levels[i] ? <Volume2 /> : <VolumeX />}
                </button>
                <span className={practice.part === i ? "accent" : ""}>{p}</span>
                <Range
                  name={p + " level"}
                  value={Math.round(100 * practice.levels[i])}
                  set={(n) => {
                    practice.levels[i] = n / 100;
                    practice.mix();
                  }}
                />
              </div>
            ))}
            {practice.hasAccompaniment && (
              <div className="mixRow">
                <button
                  aria-label={practice.accompanimentLevel ? "Mute accompaniment" : "Unmute accompaniment"}
                  onClick={() => {
                    practice.accompanimentLevel = practice.accompanimentLevel ? 0 : 0.4;
                    practice.mix();
                  }}
                >
                  {practice.accompanimentLevel ? <Volume2 /> : <VolumeX />}
                </button>
                <span>Accompaniment</span>
                <Range
                  name="Accompaniment level"
                  value={Math.round(100 * practice.accompanimentLevel)}
                  set={(n) => {
                    practice.accompanimentLevel = n / 100;
                    practice.mix();
                  }}
                />
              </div>
            )}
            <div className="row">
              {["Solo me", "Choir only", "Reset"].map((t, i) => (
                <Button
                  key={t}
                  variant="outline"
                  className="px-2 h-8 text-xs"
                  onClick={() => {
                    practice.levels = practice.parts.map((_, j) =>
                      i === 0
                        ? Number(j === practice.part)
                        : i === 1
                          ? Number(j !== practice.part) * 0.65
                          : j === practice.part
                            ? 0.85
                            : 0.48,
                    );
                    practice.accompanimentLevel = i === 0 ? 0 : 0.4;
                    practice.mix();
                  }}
                >
                  {t}
                </Button>
              ))}
            </div>
          </Popup>
        )}
        {children}
      </div>
    </section>
  );
}
