import { registerSongs, voiceSchema } from "./backend/songs.ts";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { OpenAPIHono, z, createRoute } from "@hono/zod-openapi";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { drizzle as pg } from "drizzle-orm/postgres-js";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";
import {ranges,since,scoringReport,reportSchema} from "./backend/scoring.ts";
import type { Take } from "./src/take.ts";
import { parts, men } from "./src/music.ts";

const sessions = pgTable("practice_sessions", {
  id: serial().primaryKey(),
  singer: text().notNull(),
  part: text({ enum: [...parts, ...men] as const }).notNull(),
  seconds: integer().notNull(),
  accuracy: integer(),
  take: jsonb().$type<Take>(),
  played: timestamp({ withTimezone: true, mode: "string" })
    .defaultNow()
    .notNull(),
});
const db = process.env.DATABASE_URL
  ? pg(process.env.DATABASE_URL)
  : drizzle(new PGlite(process.env.DATA_DIR || ".data"));
await db.execute(sql`CREATE TABLE IF NOT EXISTS practice_sessions (
  id serial PRIMARY KEY, singer text NOT NULL, part text NOT NULL, seconds integer NOT NULL,
  accuracy integer, played timestamptz NOT NULL DEFAULT now())`);

await db.execute(
  sql`ALTER TABLE practice_sessions ADD COLUMN IF NOT EXISTS take jsonb`,
);
const api = new OpenAPIHono();
export type Database = typeof db;
await registerSongs(api, db);
const take = z.object({
  score: z
    .object({
      title: z.string(),
      id: z.string(),
      revision: z.number().int(),
      track: z.array(voiceSchema),
      boundaries: z.array(z.number()),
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
  frames: z
    .array(
      z.tuple([
        z.number().nonnegative(),
        z.number().int().min(-5000).max(5000),
      ]),
    )
    .max(150000),
  recorded: z.boolean(),
});
const entry = z.object({
  take: take.nullish(),
  part: z.enum([...parts, ...men]),
  seconds: z.number().int().positive().max(86400),
  accuracy: z.number().int().min(0).max(100).nullable(),
});
const path = "/api/practice/{singer}";
const params = z.object({ singer: z.uuid() });
const recorded = (singer:string)=>and(eq(sessions.singer,singer),sql`${sessions.take}->'recorded' = 'true'::jsonb`)
api.openapi(createRoute({
 method:"get",path:path+"/scoring",
 request:{params,query:z.object({range:z.enum(ranges).default("all")})},
 responses:{200:{description:"Pitch averages and recordings by song and voice part",content:{"application/json":{schema:reportSchema}}}}
}),async c=>{
  const {singer}=c.req.valid("param")
  const start=since(c.req.valid("query").range)
  const report=scoringReport()
  let before:number|undefined
  // Keep raw pitch traces on the server and load a bounded batch at a time.
  while(true){
    const batch=await db.select().from(sessions).where(and(recorded(singer),start?gte(sessions.played,start):undefined,before?lt(sessions.id,before):undefined)).orderBy(desc(sessions.id)).limit(40)
    for(const row of batch)report.add(row)
    if(batch.length<40)break
    before=batch[batch.length-1].id
  }
  return c.json(report.result)
})
api.openapi(
  createRoute({
    method: "get",
    path,
    request: {
      params,
      query: z.object({
        id:z.coerce.number().int().positive().optional(),
        offset: z.coerce.number().int().nonnegative().default(0),
      }),
    },
    responses: {
      200: {
        description: "Recent rehearsals",
        content: {
          "application/json": {
            schema: z.array(
              entry.extend({ played: z.string(), id: z.number() }),
            ),
          },
        },
      },
    },
  }),
  async (c) => {
    const { singer } = c.req.valid("param");
    const {id}=c.req.valid("query");
    const rows = await db
      .select()
      .from(sessions)
      .where(and(recorded(singer),id?eq(sessions.id,id):undefined))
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
        content: { "application/json": { schema: entry.extend({take:take.extend({recorded:z.literal(true)})}) } },
      },
    },
    responses: {
      201: {
        description: "Rehearsal saved",
        content: {
          "application/json": { schema: z.object({ id: z.number() }) },
        },
      },
    },
  }),
  async (c) => {
    const [saved] = await db
      .insert(sessions)
      .values({ ...c.req.valid("param"), ...c.req.valid("json") })
      .returning();
    return c.json({ id: saved.id }, 201);
  },
);
api.doc("/api/openapi.json", {
  openapi: "3.1.0",
  info: { title: "Utantill", version: "1" },
});
api.use("/*", serveStatic({ root: "./dist" }));
api.get("*", serveStatic({ path: "./dist/index.html" }));
serve({
  fetch: api.fetch,
  hostname: "127.0.0.1",
  port: Number(process.env.API_PORT || 4174),
});
