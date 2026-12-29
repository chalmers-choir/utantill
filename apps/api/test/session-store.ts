import type { Session, SessionStore } from "@chalmers-choir/auth";
import type { SessionData } from "../src/auth/sessions";

export function memorySessionStore(): SessionStore<SessionData> {
  const rows = new Map<string, Session<SessionData>>();
  return {
    async insert(digest, session) {
      rows.set(digest, session);
    },
    async find(digest) {
      return rows.get(digest);
    },
    async delete(digest) {
      rows.delete(digest);
    },
    async revokeFromHub() {
      throw new Error("Back-channel logout is not supported");
    },
  };
}
