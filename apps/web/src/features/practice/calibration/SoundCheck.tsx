import { writeSetting } from "../../../app/storage";
import { preference } from "../../../app/auth";
import { useState, useEffect } from "react";
import { Volume2 } from "lucide-react";
import { Button } from "../../../shared/ui/button";
import { output, selectedDevice } from "../../../shared/audio/output";
import type { Practice } from "../audio/engine";

export function SoundCheck({ engine: e, calibrating }: { engine: Practice; calibrating: boolean }) {
  const [inputStatus, inputMessage] = useState("");
  const [listing, setListing] = useState(false);
  const [devices, list] = useState<MediaDeviceInfo[]>([]);
  const [selected, select] = useState(selectedDevice);
  const [status, report] = useState("");
  const [testing, wait] = useState(false);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let active = true;
    const refresh = () =>
      void media
        .enumerateDevices()
        .then((items) => {
          if (active) list(items);
        })
        .catch(() => {});
    refresh();
    media.addEventListener?.("devicechange", refresh);
    return () => {
      active = false;
      media.removeEventListener?.("devicechange", refresh);
    };
  }, [e.stream]);
  const named = devices.filter((d) => d.deviceId && d.deviceId !== "default");
  const inputs = named.filter((d) => d.kind === "audioinput");
  const outputs = named.filter((d) => d.kind === "audiooutput");
  async function showInputs() {
    setListing(true);
    inputMessage("");
    try {
      const temporary = await navigator.mediaDevices.getUserMedia({ audio: true });
      try {
        list(await navigator.mediaDevices.enumerateDevices());
      } finally {
        temporary.getTracks().forEach((track) => track.stop());
      }
    } catch {
      inputMessage("Allow microphone access in your browser to list inputs.");
    } finally {
      setListing(false);
    }
  }
  const locked = e.pending || e.recording || calibrating || listing;
  async function test() {
    wait(true);
    report("Playing three notes…");
    const ctx = output();
    const meter = ctx.createAnalyser();
    meter.connect(ctx.destination);
    const tones = [330, 415, 494].map((hz, i) => {
      const osc = ctx.createOscillator(),
        gain = ctx.createGain(),
        at = ctx.currentTime + 0.06 + i * 0.32;
      osc.frequency.value = hz;
      gain.gain
        .setValueAtTime(0, at)
        .linearRampToValueAtTime(0.14, at + 0.02)
        .exponentialRampToValueAtTime(0.0001, at + 0.31);
      osc.connect(gain).connect(meter);
      osc.start(at);
      osc.stop(at + 0.32);
      return osc;
    });
    let peak = 0;
    const data = new Float32Array(meter.fftSize);
    const timer = setInterval(() => {
      meter.getFloatTimeDomainData(data);
      peak = Math.max(peak, ...data);
    }, 40);
    setTimeout(() => {
      clearInterval(timer);
      tones.forEach((t) => t.disconnect());
      meter.disconnect();
      report(
        peak > 0.001
          ? "Browser output detected. If silent, check the tab mute setting and your system output device."
          : "Audio is blocked or interrupted. Allow sound for this site and try again.",
      );
      wait(false);
    }, 1200);
  }
  return (
    <div className="delayTest">
      <div className="row">
        <label htmlFor="mic-input">
          <strong>Microphone input</strong>
        </label>
        {!e.stream && !inputs.some((d) => d.label) && (
          <Button variant="outline" disabled={locked} onClick={showInputs}>
            Show microphones
          </Button>
        )}
      </div>
      <select
        id="mic-input"
        value={e.inputId}
        disabled={locked}
        onChange={async (event) => {
          const id = event.target.value;
          if (await e.chooseInput(id)) {
            const saved = writeSetting(preference("microphone"), id);
            inputMessage(
              saved
                ? "Microphone saved for this browser. Check the timing compensation for this input."
                : "Microphone changed for this session only.",
            );
          } else inputMessage(e.error || "Could not change microphone.");
        }}
      >
        <option value="">System default</option>
        {e.inputId && !inputs.some((d) => d.deviceId === e.inputId) && (
          <option value={e.inputId}>Saved microphone (not listed)</option>
        )}
        {inputs.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || "Microphone " + (i + 1)}
          </option>
        ))}
      </select>
      {e.recording ? <p>Pause recording to change microphones.</p> : inputStatus && <p role="status">{inputStatus}</p>}
      <div className="row">
        <strong>Audio output</strong>
        <Button variant="outline" disabled={testing} onClick={test}>
          <Volume2 />
          Test sound
        </Button>
      </div>
      {"setSinkId" in AudioContext.prototype && (
        <select
          aria-label="Audio output"
          value={selected}
          onChange={async (ev) => {
            const id = ev.target.value;
            try {
              await output().setSinkId!(id);
              select(id);
              report("Output updated. Test sound before calibrating.");
            } catch {
              report("Could not switch output. Choose the device in system settings.");
            }
          }}
        >
          <option value="">System default</option>
          {outputs.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || "Output " + (i + 1)}
            </option>
          ))}
        </select>
      )}
      {(!e.volume || !e.levels.some(Boolean)) && (
        <Button
          variant="outline"
          onClick={() => {
            e.volume = 0.78;
            e.levels = e.levels.map((_, i) => (i === e.part ? 0.85 : 0.48));
            e.mix();
          }}
        >
          Unmute practice audio
        </Button>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
