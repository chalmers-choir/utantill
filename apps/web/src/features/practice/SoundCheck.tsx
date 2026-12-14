import { useState, useEffect } from "react";
import { Volume2 } from "lucide-react";
import { Button } from "../../shared/ui/button";
import { output, selectedDevice } from "../../shared/audio/output";
import type { Practice } from "./engine";

export function SoundCheck({ engine: e }: { engine: Practice }) {
  const [devices, list] = useState<MediaDeviceInfo[]>([]);
  const [selected, select] = useState(selectedDevice);
  const [status, report] = useState("");
  const [testing, wait] = useState(false);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media) return;
    const refresh = () =>
      void media
        .enumerateDevices()
        .then((items) =>
          list(
            items.filter(
              (d) =>
                d.kind === "audiooutput" &&
                d.deviceId &&
                d.deviceId !== "default",
            ),
          ),
        )
        .catch(() => {});
    refresh();
    media.addEventListener?.("devicechange", refresh);
    return () => media.removeEventListener?.("devicechange", refresh);
  }, [e.stream]);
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
              report(
                "Could not switch output. Choose the device in system settings.",
              );
            }
          }}
        >
          <option value="">System default</option>
          {devices.map((d, i) => (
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
