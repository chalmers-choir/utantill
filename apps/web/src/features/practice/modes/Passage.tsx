import { useLayoutEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, Mic, Play, Pause, RotateCcw } from "lucide-react";
import { singer } from "../../../app/auth";
import { Button } from "../../../shared/ui/button";
import { practice as e } from "../session/session";
import { wordsText, type Phrase } from "./phrases";
import { Score } from "../notation/Score";
import { Transport } from "../Transport";

export function Passage({
  lines,
  slow,
  selectPart,
}: {
  lines: Phrase[];
  slow: boolean;
  selectPart: (part: number) => void;
}) {
  const track = e.song.tracks[e.part];
  const [index, setIndex] = useState(0);
  const [bounds, setBounds] = useState<[number, number]>();
  const [auto, setAuto] = useState(true);
  const [report, setReport] = useState("");
  const [adjusting, adjust] = useState(false);
  const options = useMemo(
    () =>
      adjusting
        ? track.map((n, j) => (
            <option key={j} value={j}>
              {j + 1} · Bar {n.bar + 1} · {n.name} {n.word}
            </option>
          ))
        : null,
    [adjusting, track],
  );
  const choices = useMemo(
    () =>
      lines.map((l, i) => (
        <option key={l.start} value={i}>
          {i + 1}. {wordsText(l.words) || "Measure " + (l.bar + 1)}
        </option>
      )),
    [lines],
  );
  const line = lines[index];
  const first = bounds?.[0] ?? track.findIndex((n) => n.start === line.start);
  const last = bounds?.[1] ?? track.findIndex((n) => n.start + n.duration === line.end);
  const end = track[last].start + track[last].duration;
  const speed = Math.round((100 * e.bpm) / e.song.bpm);

  useLayoutEffect(() => {
    const playing = e.running;
    e.finish();
    e.passage = { start: track[first].start, end };
    e.loop = true;
    e.restart();
    setReport("");
    if (playing) e.play(true);
  }, [track, first, end]);

  useLayoutEffect(() => {
    e.onPass = () => {
      const heard = e.scores.slice(first, last + 1).filter((t) => t?.heard).length;
      const count = last - first + 1;
      const score = e.score;
      setReport(score === null ? "Pass complete" : `${score}% pitch · ${heard} of ${count} notes heard`);
      if (slow && auto && heard >= count * 0.8 && (score ?? 0) >= 80)
        e.bpm = Math.min(e.song.bpm, e.bpm + Math.max(1, Math.round(e.song.bpm * 0.05)));
    };
    return () => {
      e.onPass = undefined;
    };
  }, [slow, auto, first, last]);

  function go(i: number) {
    setIndex(i);
    setBounds(undefined);
  }
  function changeSpeed(speed: number) {
    const playing = e.running;
    e.finish();
    e.bpm = Math.round((e.song.bpm * speed) / 100);
    setReport("");
    e.restart();
    if (playing) e.play(true);
  }
  return (
    <>
      <div className="modeTools">
        <Button
          size="icon"
          variant="ghost"
          aria-label="Previous phrase"
          disabled={!index}
          onClick={() => go(index - 1)}
        >
          <ArrowLeft />
        </Button>
        <select aria-label="Phrase" value={index} onChange={(ev) => go(+ev.target.value)}>
          {choices}
        </select>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Next phrase"
          disabled={index === lines.length - 1}
          onClick={() => go(index + 1)}
        >
          <ArrowRight />
        </Button>
        <details className="adjustPhrase" onToggle={(ev) => adjust(ev.currentTarget.open)}>
          <summary>Adjust phrase</summary>
          <div className="popup">
            {["First note", "Last note"].map((label, i) => (
              <label key={label}>
                {label}
                <select
                  value={i ? last : first}
                  onChange={(ev) => {
                    const n = +ev.target.value;
                    setBounds(i ? [Math.min(n, first), n] : [n, Math.max(last, n)]);
                  }}
                >
                  {options}
                </select>
              </label>
            ))}
            <Button variant="outline" onClick={() => setBounds(undefined)}>
              Reset phrase
            </Button>
          </div>
        </details>
        <span role="status">{report}</span>
      </div>
      <Score engine={e} selectPart={selectPart} />
      <div className="modeTools">
        {slow && (
          <>
            <label>
              Speed{" "}
              <input
                type="range"
                min={40}
                max={100}
                step={5}
                value={speed}
                onChange={(ev) => changeSpeed(+ev.target.value)}
              />{" "}
              {speed}%
            </label>
            {singer && (
              <label>
                <input type="checkbox" checked={auto} onChange={(ev) => setAuto(ev.target.checked)} />
                +5% at 80% pitch and 80% of notes heard
              </label>
            )}
          </>
        )}
        {singer && (
          <Button variant="outline" disabled={e.pending} onClick={() => void e.mic()}>
            <Mic />
            {e.stream ? "Turn off mic" : "Enable pitch"}
          </Button>
        )}
        <Button variant="outline" aria-label="Restart phrase" onClick={() => e.restart()}>
          <RotateCcw />
        </Button>
        <Button onClick={() => e.toggle()} disabled={e.pending}>
          {e.running ? <Pause /> : <Play />}
          {e.count || (e.running ? "Pause" : "Loop phrase")}
        </Button>
      </div>
    </>
  );
}

export function Memory({ selectPart }: { selectPart: (part: number) => void }) {
  const [parity, hide] = useState(1);
  const [revealed, reveal] = useState(false);
  return (
    <>
      <div className="modeTools">
        <label>
          Hide{" "}
          <select
            value={parity}
            onChange={(ev) => {
              hide(+ev.target.value);
              reveal(false);
            }}
          >
            <option value={1}>Even bars</option>
            <option value={0}>Odd bars</option>
          </select>
        </label>
        <Button variant="outline" aria-pressed={revealed} onClick={() => reveal(!revealed)}>
          <Eye />
          {revealed ? "Hide again" : "Reveal"}
        </Button>
      </div>
      <Score engine={e} selectPart={selectPart} hidden={revealed ? undefined : parity} />
      <Transport />
    </>
  );
}
