type RoutedContext = AudioContext & {
  setSinkId?: (id: string) => Promise<void>;
  sinkId?: string;
};
let shared: RoutedContext | undefined;
export function output() {
  if (!shared || shared.state === "closed")
    shared = new AudioContext({ latencyHint: "interactive" });
  if (shared.state !== "running") void shared.resume().catch(() => {});
  return shared;
}
export function selectedDevice() {
  return shared?.sinkId ?? "";
}
