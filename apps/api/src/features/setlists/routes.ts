import { createRoute, z } from "@hono/zod-openapi";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Setlist } from "@utantill/core/api";
import { userOf, type Api, type Session } from "../../auth/routes";
import type { Database } from "../../db/connection";
import { setlists, setlistSongs, songs } from "../../db/schema";
import { log } from "../../log";
import { visibleSongs } from "../library/access";
import { json } from "../library/routes";

const setlistSchema = z.object({
  id: z.string(),
  title: z.string(),
  date: z.string().optional(),
  notes: z.string().optional(),
  songs: z.array(z.object({ songId: z.string(), title: z.string(), note: z.string().optional() })),
});
const inputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  date: z.iso.date().nullish(),
  notes: z.string().max(4000).nullish(),
  songs: z.array(z.object({ songId: z.string().min(1), note: z.string().max(300).nullish() })).max(200),
});
const params = z.object({ id: z.string() });
const error = { description: "Setlist unavailable or invalid" };
const body = { required: true, content: { "application/json": { schema: inputSchema } } };

export function registerSetlists(api: Api, db: Database) {
  // Songs the user cannot see are left out, keeping the order of the rest.
  async function load(rows: (typeof setlists.$inferSelect)[], user: Session | undefined): Promise<Setlist[]> {
    const entries = rows.length
      ? await db
          .select({
            setlistId: setlistSongs.setlistId,
            songId: setlistSongs.songId,
            note: setlistSongs.note,
            title: songs.title,
          })
          .from(setlistSongs)
          .innerJoin(songs, eq(songs.id, setlistSongs.songId))
          .where(
            and(
              inArray(
                setlistSongs.setlistId,
                rows.map((r) => r.id),
              ),
              visibleSongs(user),
            ),
          )
          .orderBy(asc(setlistSongs.position))
      : [];
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      ...(row.date && { date: row.date }),
      ...(row.notes && { notes: row.notes }),
      songs: entries
        .filter((e) => e.setlistId === row.id)
        .map(({ songId, title, note }) => ({ songId, title, ...(note && { note }) })),
    }));
  }

  api.openapi(
    createRoute({
      operationId: "listSetlists",
      method: "get",
      path: "/api/setlists",
      responses: { 200: json(z.array(setlistSchema), "Setlists") },
    }),
    async (c) => {
      const rows = await db
        .select()
        .from(setlists)
        .orderBy(sql`${setlists.date} DESC NULLS LAST`, desc(setlists.createdAt));
      return c.json(await load(rows, userOf(c)), 200);
    },
  );
  api.openapi(
    createRoute({
      operationId: "getSetlist",
      method: "get",
      path: "/api/setlists/{id}",
      request: { params },
      responses: { 200: json(setlistSchema, "Setlist"), 404: error },
    }),
    async (c) => {
      const setlist = await respond(c.req.valid("param").id, userOf(c));
      return setlist ? c.json(setlist, 200) : c.json({ message: "Setlist not found." }, 404);
    },
  );

  // Writes the setlist and replaces its songs. Returns a problem, if any.
  async function save(id: string, input: z.infer<typeof inputSchema>, user: Session, create: boolean) {
    const ids = [...new Set(input.songs.map((s) => s.songId))];
    const known = ids.length ? await db.select({ id: songs.id }).from(songs).where(inArray(songs.id, ids)) : [];
    if (known.length !== ids.length) return { status: 400 as const, message: "Unknown song in setlist." };
    const fields = { title: input.title, date: input.date ?? null, notes: input.notes || null };
    return db.transaction(async (tx) => {
      if (create) await tx.insert(setlists).values({ id, ...fields, createdBy: user.singer });
      else {
        const updated = await tx
          .update(setlists)
          .set({ ...fields, updatedAt: sql`now()` })
          .where(eq(setlists.id, id))
          .returning({ id: setlists.id });
        if (!updated.length) return { status: 404 as const, message: "Setlist not found." };
        await tx.delete(setlistSongs).where(eq(setlistSongs.setlistId, id));
      }
      if (input.songs.length)
        await tx
          .insert(setlistSongs)
          .values(
            input.songs.map((s, position) => ({ setlistId: id, songId: s.songId, position, note: s.note || null })),
          );
    });
  }
  const respond = async (id: string, user?: Session) =>
    (await load(await db.select().from(setlists).where(eq(setlists.id, id)), user))[0];

  api.openapi(
    createRoute({
      operationId: "createSetlist",
      method: "post",
      path: "/api/setlists",
      request: { body },
      responses: { 201: json(setlistSchema, "Setlist created"), 400: error },
    }),
    async (c) => {
      const id = randomUUID();
      const problem = await save(id, c.req.valid("json"), userOf(c)!, true);
      if (problem) return c.json({ message: problem.message }, 400);
      log.info("setlist.created", { setlistId: id, actorId: userOf(c)!.singer });
      return c.json(await respond(id, userOf(c)), 201);
    },
  );
  api.openapi(
    createRoute({
      operationId: "updateSetlist",
      method: "put",
      path: "/api/setlists/{id}",
      request: { params, body },
      responses: { 200: json(setlistSchema, "Setlist saved"), 400: error, 404: error },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const problem = await save(id, c.req.valid("json"), userOf(c)!, false);
      if (problem) return c.json({ message: problem.message }, problem.status);
      log.info("setlist.updated", { setlistId: id, actorId: userOf(c)!.singer });
      return c.json(await respond(id, userOf(c)), 200);
    },
  );
  api.openapi(
    createRoute({
      operationId: "deleteSetlist",
      method: "delete",
      path: "/api/setlists/{id}",
      request: { params },
      responses: { 204: { description: "Deleted" }, 404: error },
    }),
    async (c) => {
      const [deleted] = await db
        .delete(setlists)
        .where(eq(setlists.id, c.req.valid("param").id))
        .returning({ id: setlists.id });
      if (!deleted) return c.json({ message: "Setlist not found." }, 404);
      log.info("setlist.deleted", { setlistId: deleted.id, actorId: userOf(c)!.singer });
      return c.body(null, 204);
    },
  );
}
