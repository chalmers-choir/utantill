import { writeSetting } from "../../../app/storage";
import { useState } from "react";
import { preference } from "../../../app/auth";
import { SoundCheck } from "./SoundCheck";
import { Dialog } from "radix-ui";
import { Settings, X } from "lucide-react";
import { Button } from "../../../shared/ui/button";
import { DelayTest } from "./DelayTest";
import { Range } from "../Controls";
import { practice } from "../session/session";

export function SettingsModal() {
  const [calibrating, setCalibrating] = useState(false);
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Practice settings"
          title="Practice settings"
        >
          <Settings size={20} />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog popup">
          <div className="row">
            <Dialog.Title>Practice settings</Dialog.Title>
            <Dialog.Close aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            Use headphones so the microphone hears your voice clearly. Wired headphones give the
            shortest delay.
          </Dialog.Description>
          <label className="row">
            Microphone for live pitch
            <input type="checkbox" checked={!!practice.stream}
              disabled={practice.preparing || practice.pending || calibrating || practice.armed}
              onChange={()=>void practice.mic()}/>
          </label>
          <SoundCheck engine={practice} calibrating={calibrating} />
          <label className="row">
            Count-in with starting pitch
            <input
              type="checkbox"
              checked={practice.countIn}
              onChange={() => (practice.countIn = !practice.countIn)}
            />
          </label>
          <div className="row">
            Pitch timing compensation <b>{practice.offset} ms</b>
          </div>
          <Range
            name="Pitch timing compensation"
            max={600}
            step={1}
            value={practice.offset}
            set={(v) => {
              practice.offset = v;
              writeSetting(preference("delay"), String(v));
            }}
          />
          <DelayTest key={practice.inputId} engine={practice} busy={calibrating} setBusy={setCalibrating} />
          <details>
            <summary>How scoring works</summary>
            <p>
              When a part splits, the closest written pitch counts. Each cent away costs one point, down to zero at a semitone. The
              score averages detected pitches, skipping silence and note transitions. Green is
              within 15 cents. Negative is flat and positive is sharp.
            </p>
            <p>
              Record starts playback with your microphone. Stop or finish the piece to save your take. Each pass through a loop saves separately.
            </p>
          </details>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
