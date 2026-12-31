import { z, createRoute } from "@hono/zod-openapi";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { songs, takes } from "../../db/schema";
import { decodeFrames, encodeFrames } from "./storage";
import { userOf, type Api } from "../../auth/routes";
import { visibleOrMissing } from "../library/access";
import { ranges, since, scoringReport } from "./scoring";
import { demo, parts, men } from "@utantill/core/music";
import { bodyLimit } from "hono/body-limit";
import { tempoList, voiceList, voiceSchema, reportSchema } from "@utantill/core/report";
import { recordingProblem } from "./validation";
import type { Database } from "../../db/connection";
import { log } from "../../log";

// Rows in the shape of the practice API. A take keeps the score it was sung
// against; takes of songs the singer can no longer see are hidden.
function stored(row: typeof takes.$inferSelect) {
  return {
    id: row.id,
    part: row.voice,
    seconds: row.seconds,
    accuracy: row.accuracy,
    played: row.playedAt,
    take: {
      ...(row.clientId && { clientId: row.clientId }),
      ...(row.snapshot && { score: row.snapshot }),
      segments: row.segments,
      frames: decodeFrames(row.frames),
      recorded: row.recorded,
    },
  };
}

export function registerPractice(api: Api, db: Database) {
  api.use("/api/practice/*", bodyLimit({ maxSize: 16 * 1024 * 1024 }));
  const take = z.object({
    clientId: z.string().uuid().optional(),
    score: z
      .object({
        title: z.string().min(1).max(300),
        voices: voiceList.optional(),
        timing: z.object({ bpm: z.number().min(40).max(160), tempos: tempoList.optional() }).optional(),
        id: z.string().min(1).max(300),
        revision: z.number().int().positive(),
        track: z.array(voiceSchema).max(60000),
        boundaries: z.array(z.number()).min(2).max(10001),
      })
      .optional(),
    segments: z
      .array(
        z.object({
          at: z.number().nonnegative(),
          beat: z.number().min(0).max(30000),
          duration: z.number().positive().max(86400),
          bpm: z.number().min(40).max(160),
        }),
      )
      .min(1)
      .max(5000),
    // [time, cents relative to the main pitch, matched split offset?]
    frames: z
      .array(
        z.union([
          z.tuple([z.number().nonnegative(), z.number().int().min(-5000).max(5000)]),
          z.tuple([z.number().nonnegative(), z.number().int().min(-5000).max(5000), z.number().min(-5000).max(5000)]),
        ]),
      )
      .max(150000),
    recorded: z.boolean(),
  });
  const entry = z.object({
    take: take.nullish(),
    part: z.string().trim().min(1).max(48),
    seconds: z.number().int().positive().max(86400),
    accuracy: z.number().int().min(0).max(100).nullable(),
  });
  const path = "/api/practice/{singer}";
  const params = z.object({ singer: z.string().regex(/^[a-f0-9]{64}$/) });
  const recorded = (singer: string) => and(eq(takes.singer, singer), eq(takes.recorded, true));
  const history = () => db.select({ take: takes }).from(takes).leftJoin(songs, eq(songs.id, takes.songId)).$dynamic();
  api.openapi(
    createRoute({
      operationId: "getScoringReport",
      method: "get",
      path: path + "/scoring",
      request: { params, query: z.object({ range: z.enum(ranges).default("all") }) },
      responses: {
        200: {
          description: "Pitch averages and recordings by song and voice part",
          content: { "application/json": { schema: reportSchema } },
        },
      },
    }),
    async (c) => {
      const { singer } = c.req.valid("param");
      const start = since(c.req.valid("query").range);
      const report = scoringReport();
      let before: number | undefined;
      // Keep raw pitch traces on the server and load a bounded batch at a time.
      while (true) {
        const batch = await history()
          .where(
            and(
              recorded(singer),
              visibleOrMissing(userOf(c)),
              start ? gte(takes.playedAt, start) : undefined,
              before ? lt(takes.id, before) : undefined,
            ),
          )
          .orderBy(desc(takes.id))
          .limit(40);
        for (const { take } of batch) report.add(stored(take));
        if (batch.length < 40) break;
        before = batch[batch.length - 1].take.id;
      }
      return c.json(report.result);
    },
  );
  api.openapi(
    createRoute({
      operationId: "listPractices",
      method: "get",
      path,
      request: {
        params,
        query: z.object({
          id: z.coerce.number().int().positive().optional(),
          offset: z.coerce.number().int().nonnegative().default(0),
        }),
      },
      responses: {
        200: {
          description: "Recent rehearsals",
          content: {
            "application/json": {
              schema: z.array(entry.extend({ played: z.string(), id: z.number() })),
            },
          },
        },
      },
    }),
    async (c) => {
      const { singer } = c.req.valid("param");
      const { id } = c.req.valid("query");
      const rows = await history()
        .where(and(recorded(singer), visibleOrMissing(userOf(c)), id ? eq(takes.id, id) : undefined))
        .orderBy(desc(takes.id))
        .limit(20)
        .offset(c.req.valid("query").offset);
      return c.json(rows.map(({ take }) => stored(take)));
    },
  );
  api.openapi(
    createRoute({
      operationId: "savePractice",
      method: "post",
      path,
      request: {
        params,
        body: {
          required: true,
          content: {
            "application/json": {
              schema: entry.extend({ take: take.extend({ recorded: z.literal(true) }) }),
            },
          },
        },
      },
      responses: {
        400: { description: "Invalid recording or voice" },
        201: {
          description: "Rehearsal saved",
          content: {
            "application/json": { schema: z.object({ id: z.number() }) },
          },
        },
      },
    }),
    async (c) => {
      const { singer } = c.req.valid("param");
      const entry = c.req.valid("json");
      const problem = recordingProblem(entry.take);
      if (problem) return c.json({ message: problem }, 400);
      const names = entry.take.score?.voices ?? (entry.take.score ? [...parts, ...men] : parts);
      if (!names.some((name) => name === entry.part)) return c.json({ message: "Unknown voice in recording." }, 400);
      const { take } = entry;
      const [saved] = await db
        .insert(takes)
        .values({
          singer,
          songId: take.score?.id ?? demo.id,
          voice: entry.part,
          clientId: take.clientId ?? null,
          recorded: take.recorded,
          seconds: entry.seconds,
          accuracy: entry.accuracy,
          snapshot: take.score ?? null,
          segments: take.segments,
          frames: encodeFrames(take.frames),
        })
        .onConflictDoNothing()
        .returning({ id: takes.id });
      if (saved) {
        log.info("recording.saved", { recordingId: saved.id, actorId: singer, seconds: entry.seconds });
        return c.json(saved, 201);
      }
      // The first response may have been lost after the insert committed.
      const [prior] = await db
        .select({ id: takes.id })
        .from(takes)
        .where(and(eq(takes.singer, singer), eq(takes.clientId, take.clientId!)));
      return c.json(prior, 201);
    },
  );
}
