import { createRoute, z } from "@hono/zod-openapi";
import { asc, eq, sql } from "drizzle-orm";
import { commentAnchorSchema, commentBodySchema, type Comment, type CommentAnchor } from "@utantill/core/api";
import type { Score } from "@utantill/core/score";
import { userOf, type Api, type Session } from "../../auth/routes";
import type { Database } from "../../db/connection";
import { comments } from "../../db/schema";
import { findVisible } from "./access";
import { json } from "./routes";

const commentSchema = z.object({
  id: z.number().int(),
  songId: z.string(),
  anchor: commentAnchorSchema,
  body: z.string(),
  author: z.object({ id: z.string(), name: z.string() }),
  createdAt: z.string(),
  resolved: z.boolean(),
  mine: z.boolean(),
});
const error = { description: "Comment unavailable or not allowed" };

// A new anchor must name parts of the current score. Later edits may orphan it.
export function anchorProblem(score: Score, anchor: CommentAnchor) {
  if (anchor.kind === "song") return;
  const voices = score.parts.flatMap((p) => p.voices);
  if (anchor.kind === "measure") {
    if (!score.measures.some((m) => m.id === anchor.measure)) return "Unknown measure.";
    if (anchor.voice && !voices.some((v) => v.id === anchor.voice)) return "Unknown voice.";
    return;
  }
  const voice = voices.find((v) => v.id === anchor.voice);
  if (!voice) return "Unknown voice.";
  if (!voice.notes.some((n) => n.id === anchor.note)) return "Unknown note.";
}

function view(row: typeof comments.$inferSelect, user: Session): Comment {
  return {
    id: row.id,
    songId: row.songId,
    anchor: row.anchor,
    body: row.body,
    author: { id: row.authorId, name: row.authorName },
    createdAt: new Date(row.createdAt).toISOString(),
    resolved: row.resolved,
    mine: row.authorId === user.singer || user.canEdit === true,
  };
}

export function registerComments(api: Api, db: Database) {
  const songPath = "/api/songs/{id}/comments";
  const params = z.object({ id: z.string() });
  api.openapi(
    createRoute({
      operationId: "listComments",
      method: "get",
      path: songPath,
      request: { params },
      responses: { 200: json(z.array(commentSchema), "Comments on the song"), 404: error },
    }),
    async (c) => {
      const user = userOf(c)!;
      const song = await findVisible(db, c.req.valid("param").id, user);
      if (!song) return c.json({ message: "Song not found." }, 404);
      const rows = await db.select().from(comments).where(eq(comments.songId, song.id)).orderBy(asc(comments.id));
      return c.json(
        rows.map((row) => view(row, user)),
        200,
      );
    },
  );
  api.openapi(
    createRoute({
      operationId: "addComment",
      method: "post",
      path: songPath,
      request: {
        params,
        body: {
          required: true,
          content: {
            "application/json": { schema: z.object({ anchor: commentAnchorSchema, body: commentBodySchema }) },
          },
        },
      },
      responses: { 201: json(commentSchema, "Comment added"), 400: error, 404: error },
    }),
    async (c) => {
      const user = userOf(c)!;
      const { anchor, body } = c.req.valid("json");
      const song = await findVisible(db, c.req.valid("param").id, user);
      if (!song) return c.json({ message: "Song not found." }, 404);
      const problem = anchorProblem(song.score, anchor);
      if (problem) return c.json({ message: problem }, 400);
      const [row] = await db
        .insert(comments)
        .values({ songId: song.id, anchor, body, authorId: user.singer, authorName: user.name ?? "Singer" })
        .returning();
      return c.json(view(row, user), 201);
    },
  );

  const path = "/api/comments/{id}";
  const idParams = z.object({ id: z.coerce.number().int().positive() });
  // The comment, if its song is visible to the user.
  async function find(id: number, user: Session) {
    const [row] = await db.select().from(comments).where(eq(comments.id, id));
    return row && (await findVisible(db, row.songId, user)) ? row : undefined;
  }
  api.openapi(
    createRoute({
      operationId: "updateComment",
      method: "patch",
      path,
      request: {
        params: idParams,
        body: {
          required: true,
          content: {
            "application/json": {
              schema: z.object({ body: commentBodySchema.optional(), resolved: z.boolean().optional() }),
            },
          },
        },
      },
      responses: { 200: json(commentSchema, "Comment updated"), 403: error, 404: error },
    }),
    async (c) => {
      const user = userOf(c)!;
      const { id } = c.req.valid("param");
      const { body, resolved } = c.req.valid("json");
      const row = await find(id, user);
      if (!row) return c.json({ message: "Comment not found." }, 404);
      const author = row.authorId === user.singer;
      if (body !== undefined && !author) return c.json({ message: "Only the author can edit a comment." }, 403);
      if (resolved !== undefined && !author && !user.canEdit)
        return c.json({ message: "Only the author or an editor can resolve a comment." }, 403);
      const [saved] = await db
        .update(comments)
        .set({
          ...(body !== undefined && { body }),
          ...(resolved !== undefined && { resolved }),
          updatedAt: sql`now()`,
        })
        .where(eq(comments.id, id))
        .returning();
      return c.json(view(saved, user), 200);
    },
  );
  api.openapi(
    createRoute({
      operationId: "deleteComment",
      method: "delete",
      path,
      request: { params: idParams },
      responses: { 204: { description: "Deleted" }, 403: error, 404: error },
    }),
    async (c) => {
      const user = userOf(c)!;
      const row = await find(c.req.valid("param").id, user);
      if (!row) return c.json({ message: "Comment not found." }, 404);
      if (row.authorId !== user.singer && !user.canEdit)
        return c.json({ message: "Only the author or an editor can delete a comment." }, 403);
      await db.delete(comments).where(eq(comments.id, row.id));
      return c.body(null, 204);
    },
  );
}
