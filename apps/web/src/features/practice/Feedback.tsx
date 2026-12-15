import { recordingNotice } from "../../shared/recordingNotice";
import { Link } from "@tanstack/react-router";
import { MicOff, Mic, Maximize, Minimize, AudioLines, Target } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { signed, tuning } from "@utantill/core/take";
import { noteName } from "@utantill/core/music";
import { practice } from "./session";
import { singer } from "../../app/auth";

function RecordingControls() {
  return (
    <>
      <Button
        disabled={practice.pending || practice.preparing}
        onClick={() => void practice.mic()}
        variant="outline"
        className={"mic " + (practice.stream ? "enabled" : "")}
        title={practice.stream ? "Turn off microphone" : "Enable microphone for scoring"}
      >
        {practice.stream ? <Mic /> : <MicOff />}
        {practice.pending ? "Allow mic…" : practice.stream ? "Mic on" : "Mic off"}
      </Button>
      <Button
        variant="outline"
        className={"mic recordButton " + (practice.armed ? "armed" : "")}
        disabled={practice.pending || practice.preparing}
        aria-pressed={practice.armed}
        title={recordingNotice}
        aria-describedby={practice.armed ? "recording-notice" : undefined}
        onClick={() => void practice.arm()}
      >
        <i />
        {practice.recording ? "Recording" : practice.armed ? "Ready" : "Record"}
      </Button>
      <div className="meter">
        {[6, 11, 17, 10, 22, 14, 8, 16, 20, 11, 6].map((n, i) => (
          <i
            key={i}
            style={{
              height: n,
              background: practice.level > i / 11 ? "#298667" : undefined,
            }}
          />
        ))}
      </div>
      <div className="stat">
        <AudioLines /> <span>Pitch</span>{" "}
        <b>{practice.midi === null ? "—" : noteName(practice.midi)}</b>
        {practice.running && <span className="targetNote">/ {practice.targetName}</span>}
        {practice.cents !== null && (
          <small
            className={
              Math.abs(practice.cents) <= 15 ? "good" : practice.cents < 0 ? "flat" : "miss"
            }
          >
            {signed(practice.cents)}¢ {tuning(practice.cents)}
          </small>
        )}
      </div>
      <div className="stat">
        <Target />
        <span>Accuracy</span>
        <b>{practice.score === null ? "—" : practice.score + "%"}</b>
      </div>
      {!practice.running && practice.canSave && (
        <Link className="saveTake" to="/scoring">
          Save &amp; review
        </Link>
      )}
    </>
  );
}

export function Feedback({ focus, toggle }: { focus: boolean; toggle: () => void }) {
  return (
    <div className="feedback">
      {singer && <RecordingControls />}
      <div className="measure">
        Measure <b>{practice.measure + 1}</b> / {practice.bars}
      </div>
      <Button
        variant="ghost"
        size="icon"
        title={focus ? "Exit focus mode" : "Focus mode"}
        aria-label="Toggle focus mode"
        onClick={toggle}
      >
        {focus ? <Minimize /> : <Maximize />}
      </Button>
    </div>
  );
}
