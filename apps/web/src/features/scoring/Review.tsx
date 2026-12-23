import { singer as accountId } from "../../app/auth";
import {time} from "../../shared/time";
import { output } from "../../shared/audio/output";
import { useState, useEffect, useMemo, useRef } from "react";
import { ArrowLeft, Play, Pause, Trash2 } from "lucide-react";
import { PitchRoll, pitchColor as color } from "./PitchRoll";
import { Button } from "../../shared/ui/button";
import { audioBuffer, voice, type Clip } from "../../shared/audio/capture";
import { parts, notes, frequency, tuned } from "@utantill/core/music";
import {
  pitchRoll,
  passages,
  accuracy,
  bias,
  deviation,
  signed,
  empty,
  tally,
  tuning,
  type Take,
} from "@utantill/core/take";
import type { Result } from "../practice/audio/engine";

export type Session = Omit<Result, "take"> & {
  take: Take | null;
  id: number;
  played: string;
};

export function Review({
  session,
  take,
  back,
}: {
  session: Session;
  take: Take;
  back: () => void;
}) {
  const part = parts.findIndex((p) => p === session.part);
  const sequence = useMemo(() => passages(take), [take]);
  const last = take.segments.at(-1);
  const duration = last ? last.at + last.duration : session.seconds;
  const overall = useMemo(() => {
    const t = empty();
    for (const [, c] of take.frames) tally(t, c);
    return t;
  }, [take]);
  const [position, seek] = useState(0);
  const [playing, play] = useState(false);
  const [clip, setClip] = useState<Clip>();
  const [status, setStatus] = useState(
    take.recorded ? "Loading recording…" : "Voice was not recorded.",
  );
  const [reference, setReference] = useState(true);
  const [vocal, setVocal] = useState(true);
  const cached = useRef<AudioBuffer>(undefined);
  const stop = useRef(() => {});
  const guide = useRef<GainNode>(undefined);
  const singer = useRef<GainNode>(undefined);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (take.recorded)
      void voice(accountId!, session.id, "load")
        .then((c) => {
          setClip(c);
          setStatus(c ? "" : "Recording unavailable in this browser.");
        })
        .catch(() => setStatus("Could not load this recording."));
    return () => {
      stop.current();
    };
  }, [session.id, take.recorded]);
  function start(at: number) {
    stop.current();
    if (at >= duration) at = 0;
    const ac = output();
    void ac.resume();
    const zero = ac.currentTime + 0.04 - at;
    const g = (guide.current = ac.createGain()),
      v = (singer.current = ac.createGain());
    g.connect(ac.destination);
    v.connect(ac.destination);
    g.gain.value = reference ? 0.085 : 0;
    v.gain.value = vocal ? 1 : 0;
    const sources: AudioScheduledSourceNode[] = [];
    if (clip && at < clip.samples.length / clip.rate) {
      const src = ac.createBufferSource();
      src.buffer = cached.current ??= audioBuffer(ac, clip);
      src.connect(v);
      src.start(zero + at, at);
      sources.push(src);
    }
    for (const p of sequence) {
      if (p.end <= at) continue;
      const pitches = p.voice
        ? [tuned(p.voice), ...(p.voice.extra ?? []).map(n => n.midi)]
        : [notes[p.index].voices[part].midi];
      const env = ac.createGain();
      const a = zero + Math.max(at, p.at),
        b = zero + p.end,
        r = Math.min(0.02, (b - a) / 3);
      env.gain
        .setValueAtTime(0, a)
        .linearRampToValueAtTime(1, a + r)
        .setValueAtTime(1, b - r)
        .linearRampToValueAtTime(0, b);
      env.connect(g);
      for (const midi of pitches) {
        const osc = ac.createOscillator();
        osc.type = "triangle";
        osc.frequency.value = frequency(midi);
        osc.connect(env);
        osc.start(a);
        osc.stop(b);
        sources.push(osc);
      }
    }
    let frame = 0;
    stop.current = () => {
      cancelAnimationFrame(frame);
      sources.forEach((s) => s.stop());
      g.disconnect();
      v.disconnect();
    };
    play(true);
    function tick() {
      const t = Math.min(duration, Math.max(at, ac.currentTime - zero));
      seek(t);
      if (t < duration) frame = requestAnimationFrame(tick);
      else {
        stop.current();
        play(false);
      }
    }
    tick();
  }
  function jump(t: number) {
    seek(t);
    if (playing) {
      if (t >= duration) pause();
      else start(t);
    }
  }
  function pause() {
    stop.current();
    play(false);
  }
  const current = sequence.find((p) => p.at <= position && p.end > position);
  const roll = useMemo(
    () => pitchRoll(sequence, take.frames, part),
    [sequence, take.frames, part],
  );
  const point = roll.trace.find(
    ({ time }) => Math.abs(time - position) < 0.045,
  );
  return (
    <section className="review">
      <button className="back" onClick={back}>
        <ArrowLeft />
        Song recordings
      </button>
      <div className="row reviewTitle">
        <div>
          <h1>{take.score?.title ?? "Ode to Joy"}</h1>
          <p>
            {session.part} · {new Date(session.played).toLocaleString()}
          </p>
        </div>
        {overall.heard > 0 && (
          <div className="metrics">
            <div>
              <b>{accuracy(overall)}%</b>Accuracy
            </div>
            <div>
              <b>{deviation(overall)}¢</b>Avg. distance
            </div>
            <div>
              <b>{signed(bias(overall))}¢</b>Avg. offset
            </div>
          </div>
        )}
      </div>
      <section className="player replay">
        <div className="row replayTop">
          <strong>
            {!current && "Rest"}
            {current && (
              <>
                Measure{" "}
                {1 +
                  (current.voice?.bar ??
                    Math.floor(notes[current.index].start / 4))}{" "}
                ·{" "}
                {current.voice
                ? [current.voice, ...(current.voice.extra ?? [])].map(n => n.name).join(" / ")
                : notes[current.index].voices[part].name}
              </>
            )}{" "}
            {point && (
              <span style={{ color: color(point.cents) }}>
                {signed(point.cents)}¢ {tuning(point.cents)}
              </span>
            )}
          </strong>
          <div className="switches">
            {clip && (
              <label>
                <input
                  type="checkbox"
                  checked={vocal}
                  onChange={() => {
                    if (singer.current)
                      singer.current.gain.value = vocal ? 0 : 1;
                    setVocal(!vocal);
                  }}
                />{" "}
                My voice
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={reference}
                onChange={() => {
                  if (guide.current)
                    guide.current.gain.value = reference ? 0 : 0.085;
                  setReference(!reference);
                }}
              />{" "}
              Target part
            </label>
          </div>
        </div>
        <PitchRoll
          roll={roll}
          position={position}
          duration={duration}
          jump={jump}
        />
        <div className="timeline">
          <Button
            size="icon"
            className="play"
            aria-label={playing ? "Pause review" : "Play review"}
            onClick={() => (playing ? pause() : start(position))}
          >
            {playing ? <Pause /> : <Play fill="currentColor" />}
          </Button>
          {time(position)}
          <input
            type="range"
            aria-label="Review position"
            max={duration}
            value={position}
            min={0}
            step=".001"
            style={{ backgroundSize: (100 * position) / duration + "% 100%" }}
            onChange={(ev) => jump(+ev.target.value)}
          />
          {time(duration)}
        </div>
        <div className="row reviewHint">
          <p>
            {status}{" "}
            {overall.heard
              ? "The line follows your voice. Green is within 15 cents of the target."
              : "No pitches detected in this session."}
          </p>
          {clip &&
            (confirm ? (
              <div className="switches">
                <button onClick={() => setConfirm(false)}>Cancel</button>
                <button
                  className="accent"
                  onClick={async () => {
                    pause();
                    try {
                      await voice(accountId!, session.id, "delete");
                      setClip(undefined);
                      cached.current = undefined;
                      setStatus("Recording deleted.");
                    } catch {
                      setStatus("Could not delete recording.");
                    }
                    setConfirm(false);
                  }}
                >
                  Delete audio
                </button>
              </div>
            ) : (
              <button
                title="Delete recording"
                aria-label="Delete recording"
                onClick={() => setConfirm(true)}
              >
                <Trash2 />
              </button>
            ))}
        </div>
      </section>
    </section>
  );
}
