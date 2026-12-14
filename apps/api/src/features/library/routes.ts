import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { and, eq, sql } from "drizzle-orm";
import { songs } from "./storage";
import { bodyLimit } from "hono/body-limit";
import { randomUUID } from "node:crypto";
import { type Song } from "@utantill/core/music";
import { inspectZip } from "./importer";
import type { Database } from "../../db/connection";
import { voiceSchema } from "@utantill/core/report";
const label = z.string().trim().min(1).max(300);
const keySchema = z.object({
  fifths: z.number().int().min(-7).max(7),
  mode: z.enum(["major", "minor"]),
});
const metadata = z.object({
  title: label,
  composer: z.string().max(300),
  bpm: z.number().int().min(40).max(160),
});
export const schema = metadata.extend({
  key: keySchema,
  voicing: z.enum(["SATB", "TTBB"]).optional(),
  id: z.string(),
  revision: z.number().int(),
  meter: z.tuple([z.number(), z.number()]),
  meters: z.array(z.tuple([z.number(), z.number()])).optional(),
  backing: z.array(z.object({ channel: z.number().int().min(0).max(3), notes: z.array(voiceSchema) })).optional(),
  boundaries: z.array(z.number()),
  tracks: z.array(z.array(voiceSchema)),
  assets: z.array(
    z.object({
      file: z.string(),
      status: z.enum(["score", "matched", "partial", "unchecked", "mismatch"]),
      detail: z.string(),
    }),
  ),
});
const params = z.object({ id: z.string() });
const error = { description: "Song unavailable or invalid" };
const json = <T extends z.ZodType>(schema: T) => ({
  description: "Song data",
  content: { "application/json": { schema } },
});
const path = "/api/songs/{id}";
const titles = new Intl.Collator("sv", { numeric: true });
export function compareTitles(a: { title: string }, b: { title: string }) {
  const number = (title: string) => Number(/^\s*(\d+)\./.exec(title)?.[1] ?? Infinity);
  return number(a.title) - number(b.title) || titles.compare(a.title, b.title);
}

export function registerSongs(api: OpenAPIHono, db: Database, token?: string) {
  api.use("/api/songs/*", async (c, next) => {
    if (token && c.req.method !== "GET" && c.req.header("Authorization") !== "Bearer " + token)
      return c.json({ message: "An admin token is required." }, 401);
    await next();
  });
  api.use("/api/songs/import", bodyLimit({ maxSize: 65 * 1024 * 1024 }));
  api.openapi(
    createRoute({
      method: "get",
      path: "/api/songs",
      responses: { 200: json(z.array(schema.omit({ tracks: true, backing: true }))) },
    }),
    async (c) => {
      const rows = await db.select({
        info: sql<Omit<Song, "tracks" | "backing">>`${songs.score} - 'tracks' - 'backing'`,
      }).from(songs);
      return c.json(rows.map(row => row.info).sort(compareTitles));
    },
  );
  api.openapi(
    createRoute({
      method: "post",
      path: "/api/songs/import",
      request: {
        body: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: z.object({
                file: z.instanceof(File).openapi({ type: "string", format: "binary" }),
                mode: z.enum(["preview", "save"]),
              }),
            },
          },
        },
      },
      responses: { 200: json(schema), 400: error },
    }),
    async (c) => {
      const { file, mode } = c.req.valid("form");
      if (file.size > 64 * 1024 * 1024) return c.json({ message: "ZIP limit is 64 MB." }, 400);
      const bytes = Buffer.from(await file.arrayBuffer());
      let song: Song;
      try {
        song = await inspectZip(bytes);
        schema.parse(song);
      } catch (err) {
        return c.json({ message: err instanceof Error ? err.message : "Cannot read ZIP." }, 400);
      }
      if (mode === "save") {
        if (song.assets.some((a) => a.status === "mismatch"))
          return c.json({ message: "Resolve mismatched files before importing." }, 400);
        song.id = randomUUID();
        await db.insert(songs).values({
          id: song.id,
          revision: 1,
          score: song,
          archive: bytes.toString("base64"),
        });
      }
      return c.json(song, 200);
    },
  );
  async function find(id: string) {
    return (await db.select({ song: songs.score }).from(songs).where(eq(songs.id, id)))[0]?.song;
  }
  api.openapi(
    createRoute({
      method: "get",
      path,
      request: { params },
      responses: { 200: json(schema), 404: error },
    }),
    async (c) => {
      const song = await find(c.req.valid("param").id);
      return song ? c.json(song, 200) : c.json({ message: "Song not found." }, 404);
    },
  );
  api.openapi(
    createRoute({
      method: "get",
      path: path + "/archive",
      request: { params },
      responses: {
        200: {
          description: "Original ZIP",
          content: {
            "application/zip": {
              schema: z.string().openapi({ format: "binary" }),
            },
          },
        },
        404: error,
      },
    }),
    async (c) => {
      const [row] = await db
        .select({ archive: songs.archive })
        .from(songs)
        .where(eq(songs.id, c.req.valid("param").id));
      if (!row?.archive) return c.json({ message: "No source ZIP." }, 404);
      return c.body(Buffer.from(row.archive, "base64"), 200, {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="score.zip"',
      });
    },
  );
  const edits = metadata.extend({
    key: keySchema.optional(),
    revision: z.number().int(),
    offsets: z.array(z.array(voiceSchema.shape.cents)),
  });
  api.openapi(
    createRoute({
      method: "put",
      path,
      request: {
        params,
        body: {
          required: true,
          content: { "application/json": { schema: edits } },
        },
      },
      responses: { 200: json(schema), 400: error, 404: error, 409: error },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { offsets, title, composer, bpm, revision, key } = c.req.valid("json");
      const song = await find(id);
      if (!song) return c.json({ message: "Song not found." }, 404);
      if (offsets.length !== 4 || song.tracks.some((t, i) => t.length !== offsets[i]?.length))
        return c.json({ message: "Offsets do not match this score." }, 400);
      song.tracks.forEach((t, i) => t.forEach((n, j) => (n.cents = offsets[i][j])));
      Object.assign(song, { key: key ?? song.key, title, composer, bpm, revision: revision + 1 });
      const saved = await db
        .update(songs)
        .set({ revision: revision + 1, score: song })
        .where(and(eq(songs.id, id), eq(songs.revision, revision)))
        .returning();
      if (!saved.length)
        return c.json(
          {
            message: "The song changed in another window. Reload before editing.",
          },
          409,
        );
      return c.json(song, 200);
    },
  );
}
