import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { Report } from "@utantill/core/report";
import { singer } from "../../app/auth";
import { audioBuffer, localVoiceIds, voice } from "../../shared/audio/capture";
import { output } from "../../shared/audio/output";
import { time } from "../../shared/time";
import { Button } from "../../shared/ui/button";
import { findMixes, playMix, type Mix } from "./mixes";

export function MixPlayer({ rows, song }: { rows: Report["recordings"]; song?: string }) {
  const [ids, setIds] = useState<Set<IDBValidKey>>();
  const [error, setError] = useState(false);
  const [selected, select] = useState("");
  useEffect(() => {
    void localVoiceIds(singer!)
      .then(setIds)
      .catch(() => setError(true));
  }, []);
  const mixes = useMemo(() => (ids ? findMixes(rows, ids, song) : []), [ids, rows, song]);
  const mix = mixes.find((m) => m.key === selected) ?? mixes[0];
  if (error) return <p role="alert">Could not check this browser for recordings.</p>;
  if (!ids) return null;
  if (!mix)
    return (
      <p className="chartHint">
        To hear all parts together, record each part in this browser from the same starting beat at the same playback
        speed.
      </p>
    );
  return (
    <section className="paper combined replay" aria-label="All parts mix">
      <div className="row searchLine">
        <strong>All parts</strong>
        <select aria-label="Choose a mix" value={mix.key} onChange={(e) => select(e.target.value)}>
          {mixes.map((m) => (
            <option key={m.key} value={m.key}>
              {m.title} · {m.bpm} bpm · v{m.revision}
              {m.beat ? " · from beat " + (m.beat + 1) : ""}
            </option>
          ))}
        </select>
      </div>
      <Playback key={mix.key} mix={mix} />
    </section>
  );
}

function Playback({ mix }: { mix: Mix }) {
  const { duration, tracks } = mix;
  const [position, seek] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const buffers = useRef<AudioBuffer[]>(undefined);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  async function start(at: number) {
    stop.current();
    if (at >= duration) at = 0;
    let cancelled = false;
    stop.current = () => {
      cancelled = true;
    };
    setError(false);
    setLoading(true);
    try {
      const ctx = output();
      await ctx.resume();
      if (cancelled) return;
      buffers.current ??= await Promise.all(
        tracks.map(async (track) => {
          const clip = await voice(singer!, track.id, "load");
          if (!clip) throw Error();
          return audioBuffer(ctx, clip);
        }),
      );
      if (cancelled) return;
      const playback = playMix(ctx, buffers.current, at, duration);
      let frame = 0;
      stop.current = () => {
        cancelAnimationFrame(frame);
        playback.stop();
      };
      setPlaying(true);
      function tick() {
        const t = Math.min(duration, at + Math.max(0, ctx.currentTime - playback.start));
        seek(t);
        if (t < duration) frame = requestAnimationFrame(tick);
        else pause();
      }
      tick();
    } catch {
      setPlaying(false);
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  function pause() {
    stop.current();
    setPlaying(false);
  }
  return (
    <>
      <div className="timeline">
        <Button
          size="icon"
          className="play"
          disabled={loading}
          aria-label={playing ? "Pause mix" : "Play mix"}
          onClick={() => (playing ? pause() : void start(position))}
        >
          {playing ? <Pause /> : <Play fill="currentColor" />}
        </Button>
        {time(position)}
        <input
          type="range"
          aria-label="Mix position"
          min={0}
          max={duration}
          step=".001"
          value={position}
          disabled={loading}
          style={{ backgroundSize: (100 * position) / duration + "% 100%" }}
          onChange={(e) => {
            const t = +e.target.value;
            seek(t);
            if (!playing) return;
            if (t >= duration) pause();
            else void start(t);
          }}
        />
        {time(duration)}
      </div>
      {loading && <p role="status">Loading recordings…</p>}
      {error && <p role="alert">Could not play all four recordings. Reload to check browser storage.</p>}
      <details className="reviewHint">
        <summary>Recordings in this mix</summary>
        <p>Each part uses its highest-scoring compatible recording in this browser.</p>
        {tracks.map((track) => (
          <p key={track.id}>
            {track.part} · {track.accuracy === null ? "Unscored" : track.accuracy + "%"} ·{" "}
            {new Date(track.played).toLocaleString()}
          </p>
        ))}
      </details>
    </>
  );
}
