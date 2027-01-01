import type { PublicRuntime } from "@chalmers-choir/runtime";
import { createRoute, z } from "@hono/zod-openapi";
import { createAuthenticatedApp, type SignIn } from "./auth/routes";
import { sessionStore } from "./auth/sessions";
import type { SourceArchives } from "./blob";
import type { Database } from "./db/connection";
import { registerComments } from "./features/library/comments";
import { registerSongs } from "./features/library/routes";
import { registerPractice } from "./features/practice/routes";
import { registerSetlists } from "./features/setlists/routes";
import { log } from "./log";
import type { OpsReceiver } from "./ops/receiver";

const health = <Status extends string>(status: Status, description: string) => ({
  description,
  content: {
    "application/json": {
      schema: z.object({ status: z.literal(status), version: z.string(), environment: z.string().optional() }),
    },
  },
});
const healthRoute = createRoute({
  operationId: "getHealth",
  method: "get",
  path: "/api/health",
  responses: {
    200: health("ok", "The API and its database answer"),
    503: health("unavailable", "The database does not answer"),
  },
});

/** Fails when the database hangs, so that the health check answers in time. */
async function withTimeout<T>(work: PromiseLike<T>, ms = 3000) {
  let timer: Timer | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export const openapiConfig = { openapi: "3.1.0" as const, info: { title: "Utantill", version: "1" } };

export function createApp(
  db: Database,
  { version, environment }: Pick<PublicRuntime, "version" | "environment">,
  hub: SignIn | undefined,
  archives: SourceArchives,
  ops?: OpsReceiver,
  browserErrorOrigin?: string,
) {
  const app = createAuthenticatedApp(hub, sessionStore(db), ops, browserErrorOrigin);
  registerSongs(app, db, archives);
  registerComments(app, db);
  registerSetlists(app, db);
  registerPractice(app, db);
  app.doc31("/api/openapi.json", openapiConfig);
  // The health check every CSK app serves. version is the release the image was built from, so
  // csk-infra's post-deploy check can wait for a new one. The web app reads environment to decide
  // whether to announce prereleases.
  app.openapi(healthRoute, async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      await withTimeout(db.execute("SELECT 1 FROM songs LIMIT 1"));
    } catch (error) {
      log.error("health.failed", { err: error });
      return c.json({ status: "unavailable" as const, version, environment }, 503);
    }
    return c.json({ status: "ok" as const, version, environment }, 200);
  });
  app.all("/api/*", (c) => c.json({ message: "Not found" }, 404));
  return app;
}
