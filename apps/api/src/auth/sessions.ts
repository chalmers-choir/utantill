import { postgresSessions } from "@chalmers-choir/auth/db";
import { z } from "zod";
import type { Database } from "../db/connection";
import { log } from "../log";

const sessionData = z.object({
  singer: z.string(),
  canEdit: z.boolean(),
  name: z.string(),
});
export type SessionData = z.infer<typeof sessionData>;

export function sessionStore(db: Database) {
  return postgresSessions(db, (value): value is SessionData => sessionData.safeParse(value).success);
}

/** Delete expired auth records in the background, without affecting sign-in or startup. */
export async function cleanupAuthOnStartup(sessions: Pick<ReturnType<typeof sessionStore>, "cleanup">) {
  try {
    await sessions.cleanup();
  } catch (err) {
    log.error("auth.cleanup_failed", { err });
  }
}
