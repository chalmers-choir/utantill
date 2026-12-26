import { sessionDigest, type LogoutEvent, type SessionStore } from "@chalmers-choir/auth";
import { and, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import type { Database } from "../db/connection";
import { authLoginUses, authLogoutEvents, authSessions } from "../db/schema";

export type { SessionStore, Session } from "@chalmers-choir/auth";

export type SessionData = { singer: string; canEdit: boolean; name: string; authStartedAt: number };

export async function consumeLogin(db: Database, digest: string, expiresAt: number) {
  const now = new Date();
  if (expiresAt <= now.getTime()) return false;
  return db.transaction(async (tx) => {
    await tx.delete(authLoginUses).where(lte(authLoginUses.expiresAt, now));
    const rows = await tx
      .insert(authLoginUses)
      .values({ digest, expiresAt: new Date(expiresAt) })
      .onConflictDoNothing()
      .returning({ digest: authLoginUses.digest });
    return rows.length === 1;
  });
}

export function databaseSessionStore(db: Database): SessionStore<SessionData> {
  return {
    async insert(digest, session) {
      await db.transaction(async (tx) => {
        const now = new Date();
        const identity = session.identity;
        // Serialize issuing sessions and logout events for this issuer. A logout received
        // during a sign-in must not be lost, even if it arrives before the session insert.
        if (identity) {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('utantill-auth'), hashtext(${identity.issuer}))`);
        }
        await tx.delete(authSessions).where(lte(authSessions.expiresAt, now));
        await tx.delete(authLogoutEvents).where(lte(authLogoutEvents.expiresAt, now));
        if (identity) {
          const [logout] = await tx
            .select({ digest: authLogoutEvents.digest })
            .from(authLogoutEvents)
            .where(
              and(
                eq(authLogoutEvents.issuer, identity.issuer),
                // JWT iat has second precision. Conservatively catch sign-ins begun in that second.
                gte(authLogoutEvents.issuedAt, new Date(Math.floor(session.data.authStartedAt / 1000) * 1000)),
                or(isNull(authLogoutEvents.subject), eq(authLogoutEvents.subject, identity.subject)),
                identity.sid
                  ? or(isNull(authLogoutEvents.sid), eq(authLogoutEvents.sid, identity.sid))
                  : isNull(authLogoutEvents.sid),
              ),
            )
            .limit(1);
          if (logout) throw new Error("Sign-in interrupted by Hub logout");
        }
        await tx.insert(authSessions).values({
          digest,
          singer: session.data.singer,
          canEdit: session.data.canEdit,
          name: session.data.name,
          issuer: identity?.issuer,
          subject: identity?.subject,
          sid: identity?.sid,
          authStartedAt: new Date(session.data.authStartedAt),
          issuedAt: new Date(session.issuedAt),
          expiresAt: new Date(session.expiresAt),
        });
      });
    },
    async find(digest) {
      const [row] = await db.select().from(authSessions).where(eq(authSessions.digest, digest));
      if (!row) return undefined;
      return {
        data: { singer: row.singer, canEdit: row.canEdit, name: row.name, authStartedAt: row.authStartedAt.getTime() },
        identity:
          row.issuer && row.subject
            ? { issuer: row.issuer, subject: row.subject, ...(row.sid ? { sid: row.sid } : {}) }
            : undefined,
        issuedAt: row.issuedAt.getTime(),
        expiresAt: row.expiresAt.getTime(),
      };
    },
    async delete(digest) {
      await db.delete(authSessions).where(eq(authSessions.digest, digest));
    },
    async revokeFromHub(event: LogoutEvent) {
      if (!event.subject && !event.sid) throw new Error("Missing logout identity");
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('utantill-auth'), hashtext(${event.issuer}))`);
        const now = Date.now();
        await tx.delete(authLogoutEvents).where(lte(authLogoutEvents.expiresAt, new Date(now)));
        const [record] = await tx
          .insert(authLogoutEvents)
          .values({
            digest: sessionDigest(JSON.stringify([event.issuer, event.jti])),
            issuer: event.issuer,
            subject: event.subject,
            sid: event.sid,
            issuedAt: new Date(event.issuedAt),
            // The verifier accepts at most a ten-minute-old event plus clock tolerance.
            expiresAt: new Date(now + 12 * 60_000),
          })
          .onConflictDoNothing()
          .returning({ digest: authLogoutEvents.digest });
        if (!record) return;
        await tx
          .delete(authSessions)
          .where(
            and(
              eq(authSessions.issuer, event.issuer),
              event.subject ? eq(authSessions.subject, event.subject) : undefined,
              event.sid ? eq(authSessions.sid, event.sid) : undefined,
              lte(authSessions.authStartedAt, new Date(event.issuedAt + 999)),
            ),
          );
      });
    },
  };
}
