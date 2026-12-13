import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { and, eq, sql } from "drizzle-orm";
import { pgTable, text, jsonb, integer } from "drizzle-orm/pg-core";
import { bodyLimit } from "hono/body-limit";
import { randomUUID } from "node:crypto";
import { demo, type Song } from "../src/music.ts";
import { archivedKey,inspectZip } from "./importer.ts";
import type { Database } from "../server.ts";

export const voiceSchema = z.object({
  extra: z
    .array(z.object({ name: z.string(), midi: z.number(), line: z.number() }))
    .optional(),
  name: z.string(),
  word: z.string(),
  line: z.number().int(),
  midi: z.number().int(),
  start: z.number().nonnegative(),
  duration: z.number().positive(),
  bar: z.number().int().nonnegative(),
  cents: z.number().int().min(-100).max(100),
});
const label = z.string().trim().min(1).max(300);
const keySchema=z.object({fifths:z.number().int().min(-7).max(7),mode:z.enum(["major","minor"])})
const metadata = z.object({
  title: label,
  composer: z.string().max(300),
  bpm: z.number().int().min(40).max(160),
});
const schema = metadata.extend({
  key:keySchema,
  voicing: z.enum(["SATB", "TTBB"]).optional(),
  id: z.string(),
  revision: z.number().int(),
  meter: z.tuple([z.number(), z.number()]),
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
const songs = pgTable("songs", {
  id: text().primaryKey(),
  revision: integer().notNull(),
  score: jsonb().$type<Song>().notNull(),
  archive: text(),
});
const params = z.object({ id: z.string() });
const error = { description: "Song unavailable or invalid" };
const json = <T extends z.ZodType>(schema: T) => ({
  description: "Song data",
  content: { "application/json": { schema } },
});
const path = "/api/songs/{id}";
export async function registerSongs(api: OpenAPIHono, db: Database) {
  await db.execute(
    sql`CREATE TABLE IF NOT EXISTS songs (id text PRIMARY KEY,revision integer NOT NULL,score jsonb NOT NULL,archive text)`,
  );
  await db
    .insert(songs)
    .values({ id: demo.id, revision: 1, score: demo })
    .onConflictDoNothing();
  // Older imports have the original ZIP but no key in their normalized score.
  const missingKey=sql`(${songs.score}->'key') IS NULL`
  const missing=await db.select({id:songs.id}).from(songs).where(missingKey)
  for(const {id} of missing){
    const [row]=await db.select({archive:songs.archive}).from(songs).where(eq(songs.id,id))
    let key=demo.key
    if(row?.archive){
      try{key=archivedKey(Buffer.from(row.archive,'base64'))}
      catch{console.warn('Could not restore key for',id)}
    }
    await db.update(songs).set({score:sql`jsonb_set(${songs.score},'{key}',${JSON.stringify(key)}::jsonb)`}).where(and(eq(songs.id,id),missingKey))
  }
  api.use("/api/songs/*", async (c, next) => {
    const token = process.env.ADMIN_TOKEN;
    if (
      token &&
      c.req.method !== "GET" &&
      c.req.header("Authorization") !== "Bearer " + token
    )
      return c.json({ message: "An admin token is required." }, 401);
    await next();
  });
  api.use("/api/songs/import", bodyLimit({ maxSize: 65 * 1024 * 1024 }));
  api.openapi(
    createRoute({
      method: "get",
      path: "/api/songs",
      responses: { 200: json(z.array(schema.omit({ tracks: true }))) },
    }),
    async (c) => {
      const rows = await db
        .select({ score: songs.score })
        .from(songs)
        .orderBy(songs.id);
      return c.json(rows.map(({ score: { tracks, ...info } }) => info));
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
                file: z
                  .instanceof(File)
                  .openapi({ type: "string", format: "binary" }),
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
      if (file.size > 64 * 1024 * 1024)
        return c.json({ message: "ZIP limit is 64 MB." }, 400);
      const bytes = Buffer.from(await file.arrayBuffer());
      let song: Song;
      try {
        song = await inspectZip(bytes);
        schema.parse(song);
      } catch (err) {
        return c.json(
          { message: err instanceof Error ? err.message : "Cannot read ZIP." },
          400,
        );
      }
      if (mode === "save") {
        if (song.assets.some((a) => a.status === "mismatch"))
          return c.json(
            { message: "Resolve mismatched files before importing." },
            400,
          );
        song.id = randomUUID();
        await db
          .insert(songs)
          .values({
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
    return (
      await db.select({ song: songs.score }).from(songs).where(eq(songs.id, id))
    )[0]?.song;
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
      return song
        ? c.json(song, 200)
        : c.json({ message: "Song not found." }, 404);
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
    key:keySchema.optional(),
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
      const { offsets, title, composer, bpm, revision,key } = c.req.valid("json");
      const song = await find(id);
      if (!song) return c.json({ message: "Song not found." }, 404);
      if (
        offsets.length !== 4 ||
        song.tracks.some((t, i) => t.length !== offsets[i]?.length)
      )
        return c.json({ message: "Offsets do not match this score." }, 400);
      song.tracks.forEach((t, i) =>
        t.forEach((n, j) => (n.cents = offsets[i][j])),
      );
      Object.assign(song, { key:key??song.key,title, composer, bpm, revision: revision + 1 });
      const saved = await db
        .update(songs)
        .set({ revision: revision + 1, score: song })
        .where(and(eq(songs.id, id), eq(songs.revision, revision)))
        .returning();
      if (!saved.length)
        return c.json(
          {
            message:
              "The song changed in another window. Reload before editing.",
          },
          409,
        );
      return c.json(song, 200);
    },
  );
}
