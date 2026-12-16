import { OpenAPIHono, z, createRoute } from "@hono/zod-openapi";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { sessions } from "./storage";
import { ranges, since, scoringReport } from "./scoring";
import { parts, men } from "@utantill/core/music";
import { bodyLimit } from "hono/body-limit";
import { tempoList, voiceList, voiceSchema, reportSchema } from "@utantill/core/report";
import { recordingProblem } from "./validation";

import type { Database } from "../../db/connection";
export function registerPractice(api: OpenAPIHono, db: Database) {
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
    frames: z.array(z.tuple([z.number().nonnegative(), z.number().int().min(-5000).max(5000)])).max(150000),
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
  const recorded = (singer: string) =>
    and(eq(sessions.singer, singer), sql`${sessions.take}->'recorded' = 'true'::jsonb`);
  api.openapi(
    createRoute({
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
        const batch = await db
          .select()
          .from(sessions)
          .where(
            and(
              recorded(singer),
              start ? gte(sessions.played, start) : undefined,
              before ? lt(sessions.id, before) : undefined,
            ),
          )
          .orderBy(desc(sessions.id))
          .limit(40);
        for (const row of batch) report.add(row);
        if (batch.length < 40) break;
        before = batch[batch.length - 1].id;
      }
      return c.json(report.result);
    },
  );
  api.openapi(
    createRoute({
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
      const rows = await db
        .select()
        .from(sessions)
        .where(and(recorded(singer), id ? eq(sessions.id, id) : undefined))
        .orderBy(desc(sessions.id))
        .limit(20)
        .offset(c.req.valid("query").offset);
      return c.json(rows.map(({ singer, ...row }) => row));
    },
  );
  api.openapi(
    createRoute({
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
      if (!names.some((name) => name === entry.part))
        return c.json({ message: "Unknown voice in recording." }, 400);
      const [saved] = await db
        .insert(sessions)
        .values({ singer, ...entry })
        .onConflictDoNothing()
        .returning({ id: sessions.id });
      if (saved) return c.json(saved, 201);
      // The first response may have been lost after the insert committed.
      const [prior] = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(eq(sessions.singer, singer), sql`${sessions.take}->>'clientId' = ${entry.take.clientId!}`),
        );
      return c.json(prior, 201);
    },
  );
}
