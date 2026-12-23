import { createLogger } from "@chalmers-choir/logging";

/** Pass IDs and counts as fields, never credentials or singers' names. */
export const log = createLogger({ service: "utantill" });
