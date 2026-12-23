import { writeSetting } from "../../../app/storage";
import { preference } from "../../../app/auth";
import { useEffect, useRef, useState } from "react";
import type { Practice } from "../audio/engine";
import { calibrate } from "./calibration";
import { Button } from "../../../shared/ui/button";
import { countInBeats, recommend, singTest } from "./singingTest";

export function DelayTest({ engine: e, busy, setBusy }: {
  engine: Practice;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<number>();
  const [live, setLive] = useState(true);
  const [beat, setBeat] = useState(-1);
  const [delays, setDelays] = useState<(number | null)[]>([]);
  const controller = useRef<AbortController>(undefined);
  useEffect(() => () => controller.current?.abort(), []);
  function clear() {
    setResult(undefined);
    setMessage("");
    setBeat(-1);
    setDelays([]);
  }
  async function test() {
    const abort = (controller.current = new AbortController());
    clear();
    setBusy(true);
    const temporary = !e.stream;
    abort.signal.onabort = () => {
      if (temporary) e.disconnect();
    };
    try {
      if (temporary) await e.mic();
      abort.signal.throwIfAborted();
      if (!e.analyser) throw Error("Allow microphone access to test delay.");
      if (live) {
        const heard = await singTest(
          e.audio(),
          e.analyser,
          abort.signal,
          setBeat,
        );
        setDelays(heard);
        const { ms, heard: matched } = recommend(heard);
        setResult(ms);
        setMessage(
          "Recommended delay of " +
            ms +
            " ms based on " +
            matched +
            " consistent beats. This includes your own timing.",
        );
      } else {
        setMessage("Listening for three tones…");
        const ms = await calibrate(e.audio(), e.analyser, abort.signal);
        setResult(ms);
        setMessage("Measured round-trip delay of " + ms + " ms.");
      }
    } catch (err) {
      if (!abort.signal.aborted)
        setMessage(
          err instanceof Error ? err.message : "Could not test delay.",
        );
    } finally {
      abort.signal.onabort = null;
      if (temporary && !abort.signal.aborted) e.disconnect();
      setBusy(false);
    }
  }
  return (
    <div className="delayTest">
      <div className="methods" role="group" aria-label="Calibration method">
        {["Sing on the beat", "Earpiece test"].map((name, i) => (
          <button
            key={name}
            disabled={busy}
            aria-pressed={live === (i === 0)}
            onClick={() => {
              clear();
              setLive(i === 0);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {live ? (
        <>
          <p>
            Wear your headphones. Listen to four clicks at 75 BPM. Sing a short
            “da” on each of the next four clicks at any comfortable pitch. Leave
            gaps between notes.
          </p>
          <div
            className={"countGuide " + (busy && beat >= countInBeats ? "singNow" : "")}
          >
            <strong>
              {busy
                ? beat < 0
                  ? "Get ready"
                  : beat < countInBeats
                    ? "Listen"
                    : "Sing now"
                : delays.length
                  ? "Your timing"
                  : "One bar of singing"}
            </strong>
            <div>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={busy && beat % 4 === i ? "pulse" : ""}>
                  {delays.length
                    ? delays[i] === null
                      ? "—"
                      : delays[i] + " ms"
                    : busy && beat < countInBeats
                      ? i + 1
                      : "da"}
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p>
          Take off your headphones and hold one earpiece near the active mic.
          Three short tones measure playback and mic delay together.
        </p>
      )}
      <div className="row">
        {busy ? (
          <Button
            variant="outline"
            onClick={() => {
              controller.current?.abort();
              clear();
            }}
          >
            Cancel test
          </Button>
        ) : (
          <Button
            variant="outline"
            disabled={e.running || e.pending}
            onClick={test}
          >
            {live ? "Start singing test" : "Test delay"}
          </Button>
        )}
        {result !== undefined && (
          <Button
            onClick={() => {
              e.offset = result;
              const saved = writeSetting(preference("delay"), String(result));
              setMessage(saved ? "Saved " + result + " ms for this browser." : "Applied for this session only.");
              setResult(undefined);
            }}
          >
            Use {result} ms
          </Button>
        )}
      </div>
      <p role="status">
        {e.running ? "Pause playback before testing." : message}
      </p>
    </div>
  );
}
