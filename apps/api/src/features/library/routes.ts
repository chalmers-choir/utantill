import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { and, eq, sql } from "drizzle-orm";
import { songs } from "./storage";
import { bodyLimit } from "hono/body-limit";
import { randomUUID } from "node:crypto";
import { type Song } from "@utantill/core/music";
import { inspectZip } from "./importer";
import type { Database } from "../../db/connection";
import { blankScore, scoreProblem } from "@utantill/core/edit";
import { zipSync } from "fflate";
import { voiceList, tempoList, voiceSchema } from "@utantill/core/report";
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
const content = metadata.extend({
  voices: voiceList.optional(),
  clefs: z.array(z.number().int().min(0).max(3)).max(16).optional(),
  tempos: tempoList.optional(),
  keyChanges: z.array(z.object({ bar: z.number().int().positive(), key: keySchema })).optional(),
  tracks: z.array(z.array(voiceSchema)).min(1).max(16),
  backing: z
    .array(z.object({ channel: z.number().int().min(0).max(15), notes: z.array(voiceSchema) }))
    .optional(),
});
export const schema = content.extend({
  key: keySchema,
  voicing: z.enum(["SATB", "TTBB"]).optional(),
  id: z.string(),
  revision: z.number().int(),
  meter: z.tuple([z.number(), z.number()]),
  meters: z.array(z.tuple([z.number(), z.number()])).optional(),
  boundaries: z.array(z.number()),
  writtenBars: z.array(z.number().int().nonnegative()).optional(),
  barLabels: z.array(z.string()).optional(),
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

export function registerSongs(api: OpenAPIHono, db: Database) {
  const limitJson = bodyLimit({ maxSize: 16 * 1024 * 1024 });
  const limitImport = bodyLimit({ maxSize: 75 * 1024 * 1024 });
  api.use("/api/songs/*", (c, next) =>
    c.req.path === "/api/songs/import" ? limitImport(c, next) : limitJson(c, next),
  );
  api.openapi(
    createRoute({
      method: "get",
      path: "/api/songs",
      responses: {
        200: json(z.array(schema.omit({ tracks: true, backing: true, writtenBars: true, barLabels: true }))),
      },
    }),
    async (c) => {
      const rows = await db
        .select({
          info: sql<Omit<Song, "tracks" | "backing">>`${songs.score} - 'tracks' - 'backing' - 'writtenBars' - 'barLabels'`,
        })
        .from(songs);
      return c.json(rows.map((row) => row.info).sort(compareTitles));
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
                draft: z.string().optional(),
                mode: z.enum(["preview", "save"]),
              }),
            },
          },
        },
      },
      responses: { 200: json(schema), 400: error },
    }),
    async (c) => {
      const { file, mode, draft } = c.req.valid("form");
      if (file.size > 64 * 1024 * 1024) return c.json({ message: "ZIP limit is 64 MB." }, 400);
      const input = Buffer.from(await file.arrayBuffer());
      const bytes = /\.(musicxml|xml|mxl)$/i.test(file.name)
        ? Buffer.from(zipSync({ [file.name.split(/[\\/]/).pop()!]: input }))
        : input;
      let song: Song;
      try {
        song = await inspectZip(bytes);
        if (draft && mode === "save") {
          const raw = JSON.parse(draft);
          // A draft omits nothing: null means the line has no such data.
          for (const name of ["voices", "clefs", "tempos", "backing"]) if (raw?.[name] === null) delete raw[name];
          const edits = content.extend({ key: keySchema }).parse(raw);
          song = {
            ...song,
            backing: undefined,
            voices: undefined,
            clefs: undefined,
            tempos: undefined,
            keyChanges: undefined,
            ...edits,
          };
        }
        schema.parse(song);
        const problem = scoreProblem(song);
        if (problem) throw Error(problem);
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
  api.openapi(
    createRoute({
      method: "post",
      path: "/api/songs/new",
      request: {
        body: {
          required: true,
          content: {
            "application/json": {
              schema: content.extend({
                key: keySchema,
                bars: z.number().int().min(1).max(1000),
                meter: z.tuple([
                  z.number().int().min(1).max(12),
                  z.union([z.literal(2), z.literal(4), z.literal(8)]),
                ]),
                voicing: z.enum(["SATB", "TTBB"]),
              }),
            },
          },
        },
      },
      responses: { 200: json(schema), 400: error },
    }),
    async (c) => {
      const { bars, meter, voicing, ...draft } = c.req.valid("json");
      const song = { ...blankScore(bars, meter, voicing), ...draft, id: randomUUID() };
      const problem = scoreProblem(song);
      if (problem) return c.json({ message: problem }, 400);
      await db.insert(songs).values({ id: song.id, revision: 1, score: song });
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
  // With tracks, an omitted voice list, clef list, tempo map or backing stays
  // as stored and null removes it.
  const edits = content.partial().extend({
    ...metadata.shape,
    voices: content.shape.voices.unwrap().nullish(),
    clefs: content.shape.clefs.unwrap().nullish(),
    tempos: content.shape.tempos.unwrap().nullish(),
    backing: content.shape.backing.unwrap().nullish(),
    key: keySchema.optional(),
    revision: z.number().int(),
    offsets: z.array(z.array(voiceSchema.shape.cents)).optional(),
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
      const { offsets, title, composer, bpm, revision, key, tracks, voices, clefs, tempos, keyChanges, backing } =
        c.req.valid("json");
      const song = await find(id);
      if (!song) return c.json({ message: "Song not found." }, 404);
      if (revision !== song.revision)
        return c.json({ message: "A newer version exists. Your changes are still open here." }, 409);
      if (tracks) {
        song.tracks = tracks;
        const lines = { voices, clefs, tempos, backing };
        for (const [name, value] of Object.entries(lines) as [keyof typeof lines, unknown][]) {
          if (value === null) delete song[name];
          else if (value !== undefined) Object.assign(song, { [name]: value });
        }
        if (keyChanges) song.keyChanges = keyChanges;
        const problem = scoreProblem(song);
        if (problem) return c.json({ message: problem }, 400);
      } else {
        if (
          !offsets ||
          offsets.length !== song.tracks.length ||
          song.tracks.some((t, i) => t.length !== offsets[i]?.length)
        )
          return c.json({ message: "Offsets do not match this score." }, 400);
        song.tracks.forEach((t, i) => t.forEach((n, j) => (n.cents = offsets[i][j])));
      }
      Object.assign(song, { key: key ?? song.key, title, composer, bpm, revision: revision + 1 });
      const saved = await db
        .update(songs)
        .set({ revision: revision + 1, score: song })
        .where(and(eq(songs.id, id), eq(songs.revision, revision)))
        .returning({ id: songs.id });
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
