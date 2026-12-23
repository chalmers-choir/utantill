import { singer } from "../../app/auth";
import { recordingNotice } from "../../shared/recordingNotice";
import { useState } from "react";
import {
  Metronome,
  SkipBack,
  SkipForward,
  RotateCcw,
  Repeat2,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Square,
  Minus,
  Plus,
  ChevronDown,
} from "lucide-react";
import { Button } from "../../shared/ui/button";
import { time } from "../../shared/time";
import { Range, Popup } from "./Controls";
import { practice } from "./session/session";

function setTempo(v: number) {
  const playing = practice.running;
  practice.stop();
  practice.bpm = Math.max(40, Math.min(160, v));
  if (playing) practice.play();
}
export function Transport() {
  const [unmuted, remember] = useState(0.78);
  const measure = practice.measure,
    { bars, beats } = practice;
  return (
    <footer>
      <div className="timeline">
        <span>{time(practice.clock.time(practice.position))}</span>
        <Range
          name="Playback position"
          max={beats}
          step={0.01}
          value={practice.position}
          set={(v) => {
            if (v < practice.first || v > practice.last) practice.loop = false;
            practice.seek(v);
          }}
        />
        <span>{time(practice.clock.time(beats))}</span>
      </div>
      <div className="controls">
        <div className="group">
          <Popup
            title="Tempo"
            button={
              <Button className="tempo" variant="outline">
                <span className="quarter">{"\ue1d5"}</span>
                {Math.round(practice.clock.bpm(practice.position))} BPM <ChevronDown size={14} />
              </Button>
            }
          >
            <div className="row">
              <button aria-label="Slower" onClick={() => setTempo(practice.bpm - 1)}>
                <Minus />
              </button>
              {practice.bpm} BPM
              <button aria-label="Faster" onClick={() => setTempo(practice.bpm + 1)}>
                <Plus />
              </button>
            </div>
            <Range name="Tempo" min={40} max={160} value={practice.bpm} set={setTempo} />
            <button className="accent" onClick={() => setTempo(practice.song.bpm)}>
              Reset to {practice.song.bpm} BPM
            </button>
          </Popup>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Metronome"
            title="Metronome"
            aria-pressed={practice.click}
            onClick={() => (practice.click = !practice.click)}
          >
            <Metronome />
          </Button>
        </div>
        <div className="group middle">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Restart"
            title="Restart and clear score"
            onClick={() => practice.restart()}
          >
            <RotateCcw />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous measure"
            title="Previous measure"
            onClick={() => practice.seek(practice.song.boundaries[Math.max(0, measure - 1)])}
          >
            <SkipBack fill="currentColor" />
          </Button>
          <Button
            size="icon"
            disabled={practice.preparing || practice.pending}
            aria-label={practice.armed ? "Finish recording" : practice.running ? "Pause" : "Play"}
            title={
              practice.armed
                ? "Finish recording (Space)"
                : practice.running
                  ? "Pause (Space)"
                  : "Play (Space)"
            }
            className="play"
            onClick={() => practice.toggle()}
          >
            {practice.count ||
              (practice.armed ? (
                <Square fill="currentColor" />
              ) : practice.running ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              ))}
          </Button>
          {singer && (
            <Button
              variant="outline"
              className={"recordButton " + (practice.armed ? "armed" : "")}
              disabled={practice.pending || practice.preparing}
              aria-pressed={practice.armed}
              aria-label={practice.armed ? "Stop recording" : "Record"}
              title={practice.armed ? "Stop recording" : recordingNotice}
              onClick={() => void practice.record()}
            >
              <i />
              <span>
                {practice.pending
                  ? "Allow mic…"
                  : practice.preparing
                    ? "Starting…"
                    : practice.armed
                      ? "Recording"
                      : "Record"}
              </span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next measure"
            title="Next measure"
            onClick={() =>
              practice.seek(
                practice.song.boundaries[Math.min((practice.loop ? practice.to : bars) - 1, measure + 1)],
              )
            }
          >
            <SkipForward fill="currentColor" />
          </Button>
          <Popup
            title="Loop measures"
            button={
              <Button
                variant="ghost"
                size="icon"
                aria-label="Loop measures"
                title="Loop measures"
                aria-pressed={practice.loop}
              >
                <Repeat2 />
              </Button>
            }
          >
            <div className="row">
              {(["from", "to"] as const).map((key) => (
                <label key={key}>
                  {key === "from" ? "From" : "To"}{" "}
                  <select
                    value={practice[key]}
                    onChange={(ev) => {
                      practice[key] = +ev.target.value;
                      if (practice.from > practice.to)
                        practice[key === "from" ? "to" : "from"] = practice[key];
                      if (practice.loop) practice.seek(practice.first);
                    }}
                  >
                    {Array.from({ length: bars }, (_, i) => (
                      <option key={i}>{i + 1}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <Button
              onClick={() => {
                practice.loop = !practice.loop;
                if (practice.loop) practice.seek(practice.first);
              }}
            >
              {practice.loop ? "Turn loop off" : "Loop measures " + practice.from + "–" + practice.to}
            </Button>
          </Popup>
        </div>
        <div className="group volume">
          <Button
            size="icon"
            variant="ghost"
            aria-label={practice.volume ? "Mute" : "Unmute"}
            onClick={() => {
              if (practice.volume) remember(practice.volume);
              practice.volume = practice.volume ? 0 : unmuted;
              practice.mix();
            }}
          >
            {practice.volume ? <Volume2 /> : <VolumeX />}
          </Button>
          <Range
            name="Backing volume"
            value={Math.round(practice.volume * 100)}
            set={(n) => {
              practice.volume = n / 100;
              practice.mix();
            }}
          />
        </div>
      </div>
    </footer>
  );
}
