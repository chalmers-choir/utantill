import { postgresSessions } from "@chalmers-choir/auth/db";
import { z } from "zod";
import type { Database } from "../db/connection";

const sessionData = z.object({
  singer: z.string(),
  canEdit: z.boolean(),
  name: z.string(),
});
export type SessionData = z.infer<typeof sessionData>;

export function sessionStore(db: Database) {
  return postgresSessions(db, (value): value is SessionData => sessionData.safeParse(value).success);
}
