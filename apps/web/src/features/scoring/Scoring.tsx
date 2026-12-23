import { reportQuery } from "./reportQuery";
import { recordingNotice } from "../../shared/recordingNotice";
import { MixPlayer } from "./MixPlayer";
import { time } from "../../shared/time";
import { useMemo, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { AudioLines, ChevronRight, Repeat2, ArrowLeft, Music2, Trash2, Play } from "lucide-react";
import type { Report } from "@utantill/core/report";
import { Review, type Session } from "./Review";
import { Button } from "../../shared/ui/button";
import { PitchRoll } from "./PitchRoll";
import { cleanSession } from "@utantill/core/pitchFilter";
import { bias, signed } from "@utantill/core/take";
import { averageRoll, suggestions, type Group } from "./pitchSummary";
import { useMutation, useQuery } from "@tanstack/react-query";
import { cache, score } from "../../app/queries";
import { Loading } from "../../shared/ui/Loading";
import { clearSongAudio, retryUploads } from "../practice/session/session";
import { visits, type Visit } from "../practice/session/history";
import "./scoring.css";

function NextBars({ groups }: { groups: Group[] }) {
  const focus = suggestions(groups);
  if (!focus.length)
    return (
      <section className="paper">
        <p>
          {groups.some((g) => g.total.heard)
            ? "No clear trouble spots. Try a longer passage."
            : "Record a phrase with your microphone to get bar suggestions."}
        </p>
      </section>
    );
  return (
    <section className="paper nextBars">
      {focus.map(({ group, bar, direction, offset, distance }, index) => (
        <div className="focusRow" key={JSON.stringify([group.song, group.part, bar])}>
          <div className="barBadge">Bar {bar + 1}</div>
          <div>
            <strong>
              {group.title} · {group.part}
            </strong>
            <p>
              {direction === "variable"
                ? "Aim for a steadier pitch"
                : direction === "flat"
                  ? "Aim a little higher"
                  : "Aim a little lower"}{" "}
              ·{" "}
              {direction === "variable"
                ? distance + "¢ average distance"
                : Math.abs(offset) + "¢ " + direction + " on average"}
            </p>
          </div>
          <Button variant={index ? "outline" : "default"} asChild>
            <Link
              to="/"
              search={{ song: group.song, part: group.part, bar: bar + 1 }}
              onPointerEnter={() => void cache.prefetchQuery(score(group.song))}
            >
              <Repeat2 size={16} />
              Loop bar {bar + 1}
            </Link>
          </Button>
        </div>
      ))}
    </section>
  );
}

function AveragePitch({ group }: { group: Group }) {
  const roll = useMemo(() => averageRoll(group), [group]);
  const [position, seek] = useState(() => roll.targets.find((t) => t.score.heard)?.at ?? 0);
  const duration = group.boundaries.at(-1)!;
  const current = roll.targets.find((t) => t.at <= position && position < t.end);
  return (
    <div className="averageChart">
      <div className="row">
        <strong>
          {current
            ? `Bar ${current.voice.bar + 1} · ${current.voice.name} · ${current.score.heard ? signed(bias(current.score)) + "¢" : "No pitch"}`
            : "Rest"}
        </strong>
        <p>Colored lines show the mean pitch for each note.</p>
      </div>
      <PitchRoll averages roll={roll} position={position} duration={duration} jump={seek} />
      <input
        aria-label="Average pitch position"
        type="range"
        value={position}
        min={0}
        max={duration}
        step={0.01}
        style={{ backgroundSize: (100 * position) / duration + "% 100%" }}
        onChange={(ev) => seek(+ev.target.value)}
      />
    </div>
  );
}

function songList(rows: Report["recordings"]) {
  const songs = new Map<string, Visit & { count: number; seconds: number }>();
  for (const visit of visits()) songs.set(visit.song, { ...visit, count: 0, seconds: 0 });
  for (const { song, title, played, part, seconds } of rows) {
    const item = songs.get(song) ?? { song, title, played, part, count: 0, seconds: 0 };
    if (Date.parse(played) > Date.parse(item.played)) Object.assign(item, { played, part, title });
    item.seconds += seconds;
    item.count++;
    songs.set(song, item);
  }
  return [...songs.values()].sort((a, b) => Date.parse(b.played) - Date.parse(a.played));
}

export function Scoring({ url }: { url: string }) {
  const { id } = useParams({ strict: false });
  const query = useQuery(reportQuery());
  const retry = useMutation({ mutationFn: retryUploads });
  if (!query.data)
    return query.error ? (
      <main className="wrap catalog problem">
        Could not load scores. <button onClick={() => void query.refetch()}>Retry</button>
      </main>
    ) : (
      <Loading>Loading scores…</Loading>
    );
  const { report, warning } = query.data;
  const songs = songList(report.recordings);
  const song = songs.find((item) => item.song === id);
  return (
    <main className="wrap catalog scoring">
      {warning && (
        <div className="row problem flex-wrap gap-2">
          <span role="status">{warning}</span>
          <Button variant="outline" disabled={retry.isPending} onClick={() => retry.mutate()}>
            {retry.isPending ? "Retrying…" : "Retry sync"}
          </Button>
        </div>
      )}
      {id ? (
        <>
          <Link className="back" to="/scoring">
            <ArrowLeft />
            Practised songs
          </Link>
          {song ? (
            <SongDetail
              key={id}
              song={song}
              report={report}
              url={url}
              refreshing={query.isFetching || query.isError}
            />
          ) : (
            <p>No practice history for this song.</p>
          )}
        </>
      ) : (
        <>
          <h1>Scoring</h1>
          {songs.length ? (
            <>
              <h2>What to practise next</h2>
              <NextBars groups={report.groups} />
              <h2>Practised songs</h2>
              <section className="paper songHistory">
                {songs.map(({ song, title, count, seconds, played, part }, i) => (
                  <Link key={song} to="/scoring/$id" params={{ id: song }} className="catalogRow">
                    <div className={"book book" + (i % 4)}>
                      <Music2 size={18} />
                    </div>
                    <div className="songInfo">
                      <b>{title}</b>
                      <p>
                        {part} · {new Date(played).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="historyCount">
                      {count} {count === 1 ? "recording" : "recordings"}
                      {count > 0 && <p>{time(seconds)}</p>}
                    </div>
                    <ChevronRight size={17} />
                  </Link>
                ))}
              </section>
            </>
          ) : (
            <section className="paper empty">
              <AudioLines />
              <h2>No practice yet</h2>
              <p>Play a song to add it here. Choose Record to get pitch feedback by bar.</p>
              <Link to="/library">Choose a song</Link>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function SongDetail({
  song,
  report,
  url,
  refreshing,
}: {
  song: Visit;
  report: Report;
  url: string;
  refreshing: boolean;
}) {
  const [review, select] = useState<Session>();
  const [count, show] = useState(20);
  const [loading, open] = useState<number>();
  const [error, fail] = useState("");
  const [cleared, mark] = useState(0);
  const [clearing, wait] = useState(false);
  const groups = report.groups.filter((g) => g.song === song.song);
  const rows = report.recordings.filter((r) => r.song === song.song);
  async function clear() {
    if (
      !window.confirm(
        "Remove all local audio for “" +
          song.title +
          "” from this browser? Scores and other songs will be kept. This cannot be undone.",
      )
    )
      return;
    wait(true);
    fail("");
    try {
      await clearSongAudio(
        song.song,
        rows.map((r) => r.id),
      );
      mark((n) => n + 1);
    } catch {
      fail("Could not clear this browser’s recordings.");
    } finally {
      wait(false);
    }
  }
  async function view(id: number) {
    open(id);
    fail("");
    try {
      const session = await cache.fetchQuery({
        queryKey: ["review", url, id],
        staleTime: Infinity,
        queryFn: async ({ signal }) => {
          const response = await fetch(url + "?id=" + id, { signal });
          if (!response.ok) throw Error();
          const [session]: Session[] = await response.json();
          if (!session?.take) throw Error();
          return cleanSession(session);
        },
      });
      select(session);
    } catch {
      fail("Could not load this recording. Please try again.");
    } finally {
      open(undefined);
    }
  }
  if (review?.take) return <Review session={review} take={review.take} back={() => select(undefined)} />;
  return (
    <>
      <div className="row heading">
        <h1>{song.title}</h1>
        <Button asChild>
          <Link to="/rehearse/$id" params={{ id: song.song }} search={{ part: song.part }}>
            <Play />
            Rehearse
          </Link>
        </Button>
      </div>
      <h2>What to practise next</h2>
      <NextBars groups={groups} />
      {groups
        .filter((g) => g.total.heard)
        .map((group) => (
          <details key={group.part} className="paper combined">
            <summary>
              Average pitch <span>{group.part}</span>
            </summary>
            <AveragePitch group={group} />
          </details>
        ))}
      <h2>Recordings</h2>
      <p>{recordingNotice}</p>
      {error && (
        <p role="alert" className="problem">
          {error}
        </p>
      )}
      {!!rows.length && <MixPlayer key={cleared} rows={rows} song={song.song} />}
      <section className="paper recordings">
        {!rows.length && <p>No recordings yet. Choose Record in the player to save a take.</p>}
        {rows.slice(0, count).map((r) => (
          <button
            key={r.id}
            className="record"
            disabled={!!loading || clearing}
            onClick={() => void view(r.id)}
          >
            <AudioLines className="soundIcon" />
            <div>
              <b>{r.part}</b>
              <p>{new Date(r.played).toLocaleString()}</p>
            </div>
            <span>{time(r.seconds)}</span>
            <span>{r.accuracy === null ? "Unscored" : r.accuracy + "%"}</span>
            <span className="accent">
              {loading === r.id ? "Opening…" : "Review"}
              <ChevronRight />
            </span>
          </button>
        ))}
        {rows.length > count && (
          <Button variant="outline" onClick={() => show(count + 20)}>
            More recordings
          </Button>
        )}
      </section>
      <div className="row clearAudio">
        <Button variant="outline" disabled={clearing || refreshing || !!loading} onClick={clear}>
          <Trash2 />
          Clear all recordings from browser
        </Button>
        {!!cleared && <p role="status">Local audio cleared for this song. Scores kept.</p>}
      </div>
    </>
  );
}
