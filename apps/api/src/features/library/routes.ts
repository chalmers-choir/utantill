import { createRoute, z } from "@hono/zod-openapi";
import { and, eq, sql } from "drizzle-orm";
import { bodyLimit } from "hono/body-limit";
import { randomUUID } from "node:crypto";
import { zipSync } from "fflate";
import { visibilitySchema, type ImportResult, type SongRecord, type SongSummary } from "@utantill/core/api";
import { scoreProblem, scoreSchema, type Score } from "@utantill/core/score";
import { userOf, type Api } from "../../auth/routes";
import type { SourceArchives } from "../../blob";
import type { Database } from "../../db/connection";
import { songs, sources } from "../../db/schema";
import { log } from "../../log";
import { findVisible, visibleSongs } from "./access";
import { importBundle } from "./import";

const assetSchema = z.object({
  file: z.string(),
  status: z.enum(["score", "matched", "partial", "unchecked", "mismatch"]),
  detail: z.string(),
});
const decisionSchema = z.object({
  key: z.string(),
  rule: z.string(),
  summary: z.string(),
  detail: z.string().optional(),
  measures: z.tuple([z.number(), z.number()]).optional(),
  severity: z.enum(["info", "warning"]),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  value: z.string().optional(),
});
const recordSchema = z
  .object({
    id: z.string(),
    revision: z.number().int(),
    visibility: visibilitySchema,
    score: z.object(scoreSchema.shape).openapi("Score"),
    assets: z.array(assetSchema),
    source: z.string().optional(),
    decisions: z.array(decisionSchema).optional(),
    updatedAt: z.string(),
  })
  .openapi("SongRecord");
const summarySchema = z.object({
  id: z.string(),
  title: z.string(),
  composer: z.string(),
  visibility: visibilitySchema,
  lines: z.array(z.string()),
  updatedAt: z.string(),
});
const resultSchema = z.object({
  score: z.object(scoreSchema.shape).openapi("Score"),
  assets: z.array(assetSchema),
  decisions: z.array(decisionSchema),
});
const overridesSchema = z.record(z.string(), z.string());

const params = z.object({ id: z.string() });
const error = {
  description: "Song unavailable or invalid",
  content: { "application/json": { schema: z.object({ message: z.string() }) } },
};
export const json = <T extends z.ZodType>(schema: T, description = "Song data") => ({
  description,
  content: { "application/json": { schema } },
});
const body = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});
const path = "/api/songs/{id}";
const titles = new Intl.Collator("sv", { numeric: true });
export function compareTitles(a: { title: string }, b: { title: string }) {
  const number = (title: string) => Number(/^\s*(\d+)\./.exec(title)?.[1] ?? Infinity);
  return number(a.title) - number(b.title) || titles.compare(a.title, b.title);
}
const iso = (time: string) => new Date(time).toISOString();

// Wraps a single score file in a ZIP. A fixed date keeps the bundle, and so
// its content hash, the same for the same file.
export function bundleUpload(name: string, bytes: Uint8Array) {
  return /\.(musicxml|xml|mxl)$/i.test(name) ? zipSync({ [name]: [bytes, { mtime: new Date(2000, 0, 1) }] }) : bytes;
}

export function record(row: typeof songs.$inferSelect): SongRecord {
  return {
    id: row.id,
    revision: row.revision,
    visibility: row.visibility,
    score: row.score,
    assets: row.assets,
    ...(row.sourceHash && { source: row.sourceHash }),
    ...(row.decisions && { decisions: row.decisions }),
    updatedAt: iso(row.updatedAt),
  };
}

// The listed copy of title and composer follows every score change.
const fromScore = (score: Score) => ({ score, title: score.title, composer: score.composer });

function parseScore(raw: unknown): Score {
  const score = scoreSchema.parse(raw);
  const problem = scoreProblem(score);
  if (problem) throw new Error(problem);
  return score;
}
const messageOf = (err: unknown, fallback: string) =>
  err instanceof z.ZodError
    ? "Invalid score: " + err.issues[0]?.path.join(".") + " " + err.issues[0]?.message
    : err instanceof Error
      ? err.message
      : fallback;

export function registerSongs(api: Api, db: Database, archives: SourceArchives) {
  const limitJson = bodyLimit({ maxSize: 16 * 1024 * 1024 });
  const limitImport = bodyLimit({ maxSize: 75 * 1024 * 1024 });
  api.use("/api/songs/*", (c, next) =>
    c.req.path === "/api/songs/import" ? limitImport(c, next) : limitJson(c, next),
  );

  api.openapi(
    createRoute({
      operationId: "listSongs",
      method: "get",
      path: "/api/songs",
      responses: { 200: json(z.array(summarySchema)) },
    }),
    async (c) => {
      const rows = await db
        .select({
          id: songs.id,
          title: songs.title,
          composer: songs.composer,
          visibility: songs.visibility,
          lines: sql<
            string[]
          >`jsonb_path_query_array(${songs.score}, '$.parts[*] ? (@.role == "voice").voices[*].name')`,
          updatedAt: songs.updatedAt,
        })
        .from(songs)
        .where(visibleSongs(userOf(c)));
      const list: SongSummary[] = rows.map((row) => ({ ...row, updatedAt: iso(row.updatedAt) }));
      return c.json(list.sort(compareTitles));
    },
  );

  api.openapi(
    createRoute({
      operationId: "getSong",
      method: "get",
      path,
      request: { params },
      responses: { 200: json(recordSchema), 401: error, 404: error },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const user = userOf(c);
      const row = await findVisible(db, id, user);
      if (row) return c.json(record(row), 200);
      // A shared link to a members' song: tell a guest to sign in.
      if (!user && (await db.select({ id: songs.id }).from(songs).where(eq(songs.id, id))).length)
        return c.json({ message: "Sign in to open this song." }, 401);
      return c.json({ message: "Song not found." }, 404);
    },
  );

  api.openapi(
    createRoute({
      operationId: "importSong",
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
                // JSON ImportOverrides.
                overrides: z.string().optional(),
                // JSON Score: an edited score to save instead of the imported one.
                draft: z.string().optional(),
                visibility: visibilitySchema.optional(),
              }),
            },
          },
        },
      },
      responses: { 200: json(z.union([resultSchema, recordSchema]), "Preview or saved song"), 400: error },
    }),
    async (c) => {
      const { file, mode, overrides, draft, visibility } = c.req.valid("form");
      if (file.size > 64 * 1024 * 1024) return c.json({ message: "ZIP limit is 64 MB." }, 400);
      const input = new Uint8Array(await file.arrayBuffer());
      const name = file.name.split(/[\\/]/).pop() || "score.zip";
      const bytes = bundleUpload(name, input);
      let result: ImportResult;
      let score: Score;
      try {
        result = await importBundle(bytes, overrides ? overridesSchema.parse(JSON.parse(overrides)) : {});
        score = parseScore(draft && mode === "save" ? JSON.parse(draft) : result.score);
      } catch (err) {
        // Usually a bad file, but a bug in the import ends here too.
        log.warn("song.import_failed", { mode, err });
        return c.json({ message: messageOf(err, "Cannot read ZIP.") }, 400);
      }
      if (mode === "preview") return c.json({ ...result, score }, 200);
      if (result.assets.some((a) => a.status === "mismatch"))
        return c.json({ message: "Resolve mismatched files before importing." }, 400);

      const user = userOf(c)!;
      const saved = await archives.save(name, bytes, async (tx, hash) => {
        const [row] = await tx
          .insert(songs)
          .values({
            id: randomUUID(),
            ...fromScore(score),
            visibility,
            assets: result.assets,
            decisions: result.decisions,
            sourceHash: hash,
            createdBy: user.singer,
            updatedBy: user.singer,
          })
          .returning();
        return row;
      });
      log.info("song.imported", {
        songId: saved.id,
        actorId: user.singer,
        warnings: result.decisions.filter((d) => d.severity === "warning").length,
      });
      return c.json(record(saved), 200);
    },
  );

  api.openapi(
    createRoute({
      operationId: "createSong",
      method: "post",
      path: "/api/songs",
      request: { body: body(z.object({ score: z.unknown(), visibility: visibilitySchema.optional() })) },
      responses: { 201: json(recordSchema), 400: error },
    }),
    async (c) => {
      const { score: raw, visibility } = c.req.valid("json");
      let score: Score;
      try {
        score = parseScore(raw);
      } catch (err) {
        return c.json({ message: messageOf(err, "Invalid score.") }, 400);
      }
      const { singer } = userOf(c)!;
      const [row] = await db
        .insert(songs)
        .values({ id: randomUUID(), ...fromScore(score), visibility, createdBy: singer, updatedBy: singer })
        .returning();
      log.info("song.created", { songId: row.id, actorId: singer });
      return c.json(record(row), 201);
    },
  );

  api.openapi(
    createRoute({
      operationId: "updateSong",
      method: "put",
      path,
      request: { params, body: body(z.object({ revision: z.number().int(), score: z.unknown() })) },
      responses: {
        200: json(recordSchema),
        400: error,
        404: error,
        409: json(z.object({ message: z.string(), revision: z.number().int() }), "A newer revision exists"),
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { revision, score: raw } = c.req.valid("json");
      let score: Score;
      try {
        score = parseScore(raw);
      } catch (err) {
        return c.json({ message: messageOf(err, "Invalid score.") }, 400);
      }
      const [saved] = await db
        .update(songs)
        .set({ ...fromScore(score), revision: revision + 1, updatedBy: userOf(c)!.singer, updatedAt: sql`now()` })
        .where(and(eq(songs.id, id), eq(songs.revision, revision)))
        .returning();
      if (saved) {
        log.info("song.updated", { songId: id, actorId: userOf(c)!.singer, revision: saved.revision });
        return c.json(record(saved), 200);
      }
      const [current] = await db.select({ revision: songs.revision }).from(songs).where(eq(songs.id, id));
      if (!current) return c.json({ message: "Song not found." }, 404);
      return c.json(
        {
          message: "The song changed in another window. Your changes are still open here.",
          revision: current.revision,
        },
        409,
      );
    },
  );

  api.openapi(
    createRoute({
      operationId: "setSongVisibility",
      method: "patch",
      path,
      request: { params, body: body(z.object({ visibility: visibilitySchema.optional() })) },
      responses: { 200: json(recordSchema), 404: error },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { visibility } = c.req.valid("json");
      const [row] = await db
        .update(songs)
        .set({ ...(visibility && { visibility }), updatedBy: userOf(c)!.singer, updatedAt: sql`now()` })
        .where(eq(songs.id, id))
        .returning();
      if (!row) return c.json({ message: "Song not found." }, 404);
      if (visibility) log.info("song.visibility_changed", { songId: id, actorId: userOf(c)!.singer, visibility });
      return c.json(record(row), 200);
    },
  );

  api.openapi(
    createRoute({
      operationId: "deleteSong",
      method: "delete",
      path,
      request: { params },
      responses: { 204: { description: "Deleted" }, 404: error },
    }),
    async (c) => {
      // The archived source stays: other songs may share it.
      const [deleted] = await db
        .delete(songs)
        .where(eq(songs.id, c.req.valid("param").id))
        .returning({ id: songs.id });
      if (!deleted) return c.json({ message: "Song not found." }, 404);
      log.info("song.deleted", { songId: deleted.id, actorId: userOf(c)!.singer });
      return c.body(null, 204);
    },
  );

  api.openapi(
    createRoute({
      operationId: "downloadSongSource",
      method: "get",
      path: path + "/source",
      request: { params },
      responses: {
        200: {
          description: "The archived upload bundle",
          content: { "application/zip": { schema: z.string().openapi({ format: "binary" }) } },
        },
        404: error,
      },
    }),
    async (c) => {
      const song = await findVisible(db, c.req.valid("param").id, userOf(c));
      const [source] = song?.sourceHash ? await db.select().from(sources).where(eq(sources.hash, song.sourceHash)) : [];
      const bytes = source && (await archives.read(source.fileId));
      if (!bytes) return c.json({ message: "No source file." }, 404);
      const name = source.filename.replace(/\.(musicxml|xml|mxl)$/i, "").replace(/\.zip$/i, "") + ".zip";
      return c.body(Buffer.from(bytes), 200, {
        "Content-Type": source.contentType,
        "Content-Disposition": `attachment; filename="${name.replace(/[^\w .()-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      });
    },
  );
}
