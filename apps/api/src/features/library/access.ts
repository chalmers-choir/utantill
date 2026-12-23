import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import type { Visibility } from "@utantill/core/api";
import type { Session } from "../../auth/routes";
import type { Database } from "../../db/connection";
import { songs } from "../../db/schema";

// Guests see public songs, singers also members' songs, editors everything.
export function levels(user: Session | undefined): Visibility[] {
  if (!user) return ["public"];
  return user.canEdit ? ["public", "members", "editors"] : ["public", "members"];
}

export const visibleSongs = (user: Session | undefined): SQL => inArray(songs.visibility, levels(user));

// For joins that may find no song row, e.g. takes of a deleted song.
export const visibleOrMissing = (user: Session | undefined) => or(isNull(songs.id), visibleSongs(user))!;

export async function findVisible(db: Database, id: string, user: Session | undefined) {
  const [row] = await db
    .select()
    .from(songs)
    .where(and(eq(songs.id, id), visibleSongs(user)));
  return row;
}
