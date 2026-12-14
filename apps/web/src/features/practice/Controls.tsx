import { type ReactNode } from "react";
import { Popover } from "radix-ui";
import { X } from "lucide-react";

export function Range({
  name,
  value,
  set,
  max = 100,
  min = 0,
  step = 1,
}: {
  name: string;
  value: number;
  set: (n: number) => void;
  max?: number;
  min?: number;
  step?: number;
}) {
  return (
    <input
      aria-label={name}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(ev) => set(Number(ev.target.value))}
      style={{ backgroundSize: (100 * (value - min)) / (max - min) + "% 100%" }}
    />
  );
}
export function Popup({
  button,
  title,
  children,
}: {
  button: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{button}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popup" sideOffset={10} collisionPadding={12}>
          <div className="row">
            <strong>{title}</strong>
            <Popover.Close aria-label="Close">
              <X size={17} />
            </Popover.Close>
          </div>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
