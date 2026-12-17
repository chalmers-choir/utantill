import type { VerovioToolkit } from "verovio/esm";

// The Verovio WASM toolkit is large, so it loads on first use in its own chunk.
let toolkit: Promise<VerovioToolkit> | undefined;
export function loadToolkit() {
  toolkit ??= Promise.all([import("verovio/wasm"), import("verovio/esm")])
    .then(async ([wasm, esm]) => new esm.VerovioToolkit(await wasm.default()))
    .catch((err) => {
      toolkit = undefined;
      throw err;
    });
  return toolkit;
}
