import { Link, useParams, useSearch, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import type { VoiceNote } from "@utantill/core/music";
import { performanceQuery } from "../../../app/queries";
import { preference, singer } from "../../../app/auth";
import { readSetting } from "../../../app/storage";
import { Loading } from "../../../shared/ui/Loading";
import { Back } from "../../library/SongInfo";
import { modes, modeKeys } from "./modes";
import { cards, phrases } from "./phrases";

function Melody({ track }: { track: VoiceNote[] }) {
  const notes = track.slice(0, 20);
  if (!notes.length) return null;
  const last = notes.at(-1)!;
  const scale = 320 / Math.max(8, last.start + last.duration - notes[0].start);
  const pitches = notes.map((n) => n.midi);
  const mid = (Math.max(...pitches) + Math.min(...pitches)) / 2;
  const step = Math.min(6, 80 / (Math.max(...pitches) - Math.min(...pitches) || 1));
  return (
    <svg className="melody" viewBox="0 0 320 100" role="img" aria-label="Opening melody of your part">
      {[20, 35, 50, 65, 80].map((y) => (
        <path key={y} d={`M0 ${y}h320`} stroke="#ffffff33" />
      ))}
      {notes.map((n, i) => (
        <rect
          key={n.start}
          rx="3"
          x={(n.start - notes[0].start) * scale}
          y={46 + (mid - n.midi) * step}
          width={Math.max(2, n.duration * scale - 3)}
          height="8"
          fill={i === 0 ? "#ffad77" : "#bdedda"}
        />
      ))}
    </svg>
  );
}

export function Rehearse() {
  const { id } = useParams({ strict: false });
  const { part } = useSearch({ strict: false });
  const navigate = useNavigate();
  const { data, error } = useQuery(performanceQuery(id!));
  if (!data)
    return error ? (
      <main className="wrap catalog">
        <Back />
        <p role="alert">{error.message}</p>
      </main>
    ) : (
      <Loading>Loading song…</Loading>
    );
  const voices = data.voices ?? [];
  const index = Math.max(0, voices.indexOf(part ?? readSetting(preference("part:" + data.id)) ?? ""));
  const selected = voices[index];
  const track = data.tracks[index];
  const lines = phrases(track);
  const hasCards = cards(lines).length > 0;
  return (
    <main className="wrap catalog rehearsal">
      <Back />
      <div className="repertoire">
        <section className="partBook">
          <h1>{data.title}</h1>
          <p>{data.composer}</p>
          <Melody track={track} />
          <label>
            Your voice part
            <select
              value={selected}
              onChange={(ev) =>
                void navigate({
                  to: "/rehearse/$id",
                  params: { id: data.id },
                  search: { part: ev.target.value },
                  replace: true,
                })
              }
            >
              {voices.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <small>
            {data.boundaries.length - 1} measures · {data.bpm} BPM
          </small>
        </section>
        <section className="modeList">
          <h2>How would you like to rehearse?</h2>
          {modeKeys.map((mode) => {
            const { name, hint, icon: Icon } = modes[mode];
            const reason =
              !singer && (mode === "follow" || mode === "test")
                ? "Sign in to rehearse with your microphone."
                : mode === "cards" && !hasCards
                  ? "This part needs more lyrics for flashcards."
                  : !track.length && mode !== "score"
                    ? "This part has no notes."
                    : mode === "memory" && data.boundaries.length < 3
                      ? "This needs at least two measures."
                      : "";
            const content = (
              <>
                <Icon />
                <div>
                  <strong>{name}</strong>
                  <p>{reason || hint}</p>
                </div>
              </>
            );
            return reason ? (
              <div className="modeRow unavailable" key={mode}>
                {content}
              </div>
            ) : (
              <Link
                className={"modeRow mode-" + mode}
                key={mode}
                to="/"
                search={{ song: data.id, part: selected, mode }}
              >
                {content}
                <ChevronRight />
              </Link>
            );
          })}
        </section>
      </div>
    </main>
  );
}
