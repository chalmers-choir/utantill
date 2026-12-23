import { useLayoutEffect, useState } from "react";
import { Mic, Pause, RotateCcw, Volume2 } from "lucide-react";
import { frequency, noteName, tuned, type VoiceNote } from "@utantill/core/music";
import { matchSplit, signed } from "@utantill/core/take";
import { Button } from "../../../shared/ui/button";
import { practice as e } from "../session/session";
import { Score } from "../notation/Score";
import { rememberPractice } from "../session/history";

const tolerance = 40;
function distance(note: VoiceNote, midi: number) {
  return matchSplit(note, [0, Math.round((midi - tuned(note)) * 100)])[1];
}

export function Follow({ selectPart }: { selectPart: (part: number) => void }) {
  const track = e.song.tracks[e.part];
  const [index, advance] = useState(0);
  const [listening, listen] = useState(false);
  const [release, waitForRelease] = useState(false);
  const [ignoreUntil, ignore] = useState(0);
  const note = track[index];
  const active = listening && !!e.stream;
  const cents =
    active && e.midi !== null && note && e.lastSample >= ignoreUntil ? distance(note, e.midi) : null;
  const close = cents !== null && Math.abs(cents) <= tolerance;

  useLayoutEffect(() => {
    e.seek(note?.start ?? e.beats);
    if (!note || !active) return;
    let since: number | undefined,
      previous = 0;
    e.onPitch = (midi, time) => {
      if (time < ignoreUntil) return;
      if (time - previous > 0.09) since = undefined;
      previous = time;
      const match = midi !== null && Math.abs(distance(note, midi)) <= tolerance;
      // A repeated pitch must first leave the target band.
      const holding = release ? !match : match;
      if (!holding) {
        since = undefined;
        return;
      }
      since ??= time;
      if (time - since < (release ? 0.065 : 0.14)) return;
      if (release) {
        waitForRelease(false);
        return;
      }
      const next = track[index + 1];
      waitForRelease(!!next && midi !== null && Math.abs(distance(next, midi)) <= tolerance);
      advance(index + 1);
      if (!next) {
        listen(false);
        e.disconnect();
      }
    };
    return () => {
      e.onPitch = undefined;
    };
  }, [index, active, note, track, release, ignoreUntil]);

  async function toggle() {
    if (active) {
      listen(false);
      e.disconnect();
      waitForRelease(false);
      return;
    }
    if (!e.stream) await e.mic();
    else e.audio();
    if (!e.stream) return;
    listen(true);
    rememberPractice(e.song.id, e.song.title, e.parts[e.part]);
  }

  function cue() {
    const ctx = e.audio();
    const tone = ctx.createOscillator(),
      volume = ctx.createGain();
    tone.frequency.value = frequency(tuned(note));
    tone.connect(volume).connect(ctx.destination);
    const now = ctx.currentTime;
    volume.gain.setValueAtTime(0, now);
    volume.gain.linearRampToValueAtTime(0.12, now + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    tone.start();
    tone.stop(now + 0.56);
    ignore(now + 0.8);
  }

  const guidance = !active
    ? "Start the mic and hold each note."
    : release
      ? "Break the sound, then repeat the note."
      : cents === null
        ? "Sing the highlighted note"
        : close
          ? "Hold it…"
          : cents < 0
            ? "Sing higher ↑"
            : "Sing lower ↓";
  return (
    <>
      <Score engine={e} selectPart={selectPart} locked />
      <div className="followPanel">
        {note ? (
          <>
            <div className="tuner" aria-hidden="true">
              <div />
              {cents !== null && (
                <i
                  className={close ? "matched" : ""}
                  style={{ height: Math.max(3, Math.min(97, 50 + cents / 5)) + "%" }}
                />
              )}
            </div>
            <div className="tuneText">
              <small>
                Note {index + 1} of {track.length}
              </small>
              <h2>
                {e.targetName}{" "}
                {cents !== null && (
                  <small>
                    {noteName(e.midi!)} · {signed(cents)}¢
                  </small>
                )}
              </h2>
              <p>{guidance}</p>
            </div>
          </>
        ) : (
          <h2 role="status">All {track.length} notes sung</h2>
        )}
        <div className="drillButtons">
          <Button
            variant="outline"
            title="Restart"
            aria-label="Restart"
            onClick={() => {
              waitForRelease(false);
              advance(0);
              ignore(e.lastSample + 0.2);
            }}
          >
            <RotateCcw />
          </Button>
          {note && (
            <>
              <Button variant="outline" onClick={cue}>
                <Volume2 /> Hear note
              </Button>
              <Button disabled={e.pending} onClick={() => void toggle()}>
                {active ? <Pause /> : <Mic />}
                {e.pending ? "Allow mic…" : active ? "Pause" : "Start mic"}
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
