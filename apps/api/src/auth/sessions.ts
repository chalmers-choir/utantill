import type { SessionStore } from "@chalmers-choir/auth";
import { eq, lte, sql } from "drizzle-orm";
import type { Database } from "../db/connection";
import { consumedLogins, sessions } from "../db/schema";

export type SessionData = { singer: string; canEdit: boolean; name: string };

export function sessionStore(db: Database): SessionStore<SessionData> {
  return {
    async insert(tokenDigest, session) {
      await db.insert(sessions).values({
        tokenDigest,
        ...session.data,
        issuedAt: new Date(session.issuedAt),
        expiresAt: new Date(session.expiresAt),
      });
    },
    async find(tokenDigest) {
      const [row] = await db.select().from(sessions).where(eq(sessions.tokenDigest, tokenDigest));
      if (!row) return undefined;
      return {
        data: { singer: row.singer, canEdit: row.canEdit, name: row.name },
        issuedAt: row.issuedAt.getTime(),
        expiresAt: row.expiresAt.getTime(),
      };
    },
    async delete(tokenDigest) {
      await db.delete(sessions).where(eq(sessions.tokenDigest, tokenDigest));
    },
    async revokeFromHub() {
      // Required by the shared adapter interface. No back-channel receiver is registered.
      throw new Error("Back-channel logout is not supported");
    },
  };
}

export function loginConsumer(db: Database) {
  return async (digest: string, expiresAt: number) => {
    const [row] = await db
      .insert(consumedLogins)
      .values({ digest, expiresAt: new Date(expiresAt) })
      .onConflictDoNothing()
      .returning({ digest: consumedLogins.digest });
    return !!row;
  };
}

export async function pruneExpiredAuth(db: Database) {
  const now = sql`statement_timestamp()`;
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.delete(consumedLogins).where(lte(consumedLogins.expiresAt, now));
}
