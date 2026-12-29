import { createLogger } from "@chalmers-choir/logging";
import type { PublicRuntime } from "@chalmers-choir/runtime";

/** Pass IDs and counts as fields, never credentials or singers' names. */
export const log = createLogger({ service: "utantill" });

/** Retain the bootstrap logger until runtime settings have passed validation. */
export function configureLog(runtime: PublicRuntime) {
  Object.assign(log, createLogger({ runtime }));
}
