export type Block = { start: number; data: Float32Array };
export type Clip = { rate: number; samples: Int16Array };

const modules = new WeakMap<AudioContext, Promise<void>>();
export async function prepare(ctx: AudioContext) {
  if (!modules.has(ctx))
    modules.set(ctx, ctx.audioWorklet.addModule("/capture.js"));
  try {
    await modules.get(ctx);
  } catch (err) {
    modules.delete(ctx);
    throw err;
  }
}

export function listen(
  ctx: AudioContext,
  input: AudioNode,
  onData: (block: Block) => void,
) {
  const tap = new AudioWorkletNode(ctx, "capture", {
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: "explicit",
  });
  tap.port.onmessage = (ev) => onData(ev.data);
  input.connect(tap);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    input.disconnect(tap);
    tap.port.close();
  };
}

export function copyBlock(block: Block, origin: number, target: Float32Array) {
  const at = block.start - origin;
  const from = Math.max(0, -at),
    to = Math.min(block.data.length, target.length - at);
  if (to > from) target.set(block.data.subarray(from, to), at + from);
}

// Each uninterrupted section has a new origin after a seek, pause or tempo change.
export class Recording {
  sections: { origin: number; at: number; blocks: Block[] }[] = [];
  stop?: () => void;
  begin(ctx: AudioContext, input: AudioNode, origin: number, at: number) {
    this.stop?.();
    const blocks: Block[] = [];
    this.sections.push({
      origin: Math.round(origin * ctx.sampleRate),
      at: Math.round(at * ctx.sampleRate),
      blocks,
    });
    this.stop = listen(ctx, input, (b) => {
      if (b.start + b.data.length > origin * ctx.sampleRate) blocks.push(b);
    });
  }
  get hasAudio(){return this.sections.some(s=>s.blocks.length>0)}
  render(rate: number, seconds: number): Clip | undefined {
    if (!this.hasAudio) return;
    const mono = new Float32Array(Math.ceil(rate * seconds));
    for (const { origin, at, blocks } of this.sections)
      for (const b of blocks) copyBlock(b, origin - at, mono);
    return {
      rate,
      samples: Int16Array.from(mono, (x) =>
        Math.round(Math.min(1, Math.max(-1, x)) * 32767),
      ),
    };
  }
}

export async function withVoices<T>(singer: string, run: (db: IDBDatabase) => Promise<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("utantill-recordings-" + singer, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("voices");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    return await run(db);
  } finally {
    db.close();
  }
}

export function localVoiceIds(singer: string) {
  return withVoices(singer, (db) => new Promise<Set<IDBValidKey>>((resolve, reject) => {
    const request = db.transaction("voices").objectStore("voices").getAllKeys();
    request.onsuccess = () => resolve(new Set(request.result));
    request.onerror = () => reject(request.error);
  }));
}

export function voice(
  singer: string,
  id: number,
  action: "load" | "delete" | "save",
  clip?: Clip,
) {
  return withVoices(singer, (db) =>
    new Promise<Clip | undefined>((resolve, reject) => {
      const tx = db.transaction(
        "voices",
        action === "load" ? "readonly" : "readwrite",
      );
      const store = tx.objectStore("voices");
      const req =
        action === "save"
          ? store.put(clip, id)
          : action === "delete"
            ? store.delete(id)
            : store.get(id);
      tx.oncomplete = () => resolve(action === "load" ? req.result : undefined);
      tx.onabort = () => reject(tx.error);
    }),
  );
}

export function audioBuffer(ctx: AudioContext, clip: Clip) {
  const buffer = ctx.createBuffer(1, clip.samples.length, clip.rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = clip.samples[i] / 32768;
  return buffer;
}
