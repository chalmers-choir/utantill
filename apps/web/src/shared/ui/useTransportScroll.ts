import {
  useEffect,
  useRef,
  type RefObject,
  type PointerEvent,
  type MouseEvent,
} from "react";

// The transport owns the position. Gestures update that same cursor rather
// than maintaining a second scroll offset that can drift during playback.
export function useTransportScroll(
  host: RefObject<HTMLDivElement | null>,
  position: number,
  pixels: number,
  end: number,
  seek: (time: number) => void,
) {
  const state = useRef({ position, pixels, end, seek });
  state.current = { position, pixels, end, seek };
  const drag = useRef<{ x: number; at: number; id: number } | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    const node = host.current!;
    function wheel(ev: WheelEvent) {
      if (ev.ctrlKey || ev.metaKey || !(ev.target as Element).closest("svg"))
        return;
      if (node.scrollHeight > node.clientHeight + 1 && !ev.deltaX && !ev.shiftKey) return;
      const { position, pixels, end, seek } = state.current;
      const delta =
        (ev.deltaX || (ev.shiftKey && ev.deltaY) || ev.deltaY) *
        (ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? node.clientWidth : 1);
      if (!delta || !pixels) return;
      const next = Math.max(0, Math.min(end, position + delta / pixels));
      if (next === position && !ev.deltaX) return;
      ev.preventDefault();
      state.current.position = next;
      seek(next);
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [host]);
  return {
    onPointerDown(ev: PointerEvent<SVGSVGElement>) {
      if (ev.button !== 0 || !ev.isPrimary) return;
      moved.current = false;
      drag.current = { x: ev.clientX, at: position, id: ev.pointerId };
    },
    onPointerMoveCapture(ev: PointerEvent<SVGSVGElement>) {
      const d = drag.current;
      if (!d || ev.pointerId !== d.id || !pixels) return;
      const dx = d.x - ev.clientX;
      if (!moved.current && Math.abs(dx) < 5) return;
      moved.current = true;
      ev.currentTarget.setPointerCapture(ev.pointerId);
      seek(Math.max(0, Math.min(end, d.at + dx / pixels)));
    },
    onPointerUp() {
      drag.current = null;
    },
    onPointerCancel() {
      drag.current = null;
    },
    onPointerLeave() {
      if (!moved.current) drag.current = null;
    },
    onClickCapture(ev: MouseEvent) {
      if (moved.current) {
        ev.preventDefault();
        ev.stopPropagation();
        moved.current = false;
      }
    },
  };
}
