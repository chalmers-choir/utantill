import { createRoute, z } from "@hono/zod-openapi";
import { createHubSignIn, readHubConfig } from "./auth/hub";
import { createAuthenticatedApp, type SignIn } from "./auth/routes";
import { loginConsumer, sessionStore } from "./auth/sessions";
import { sourceArchives, sourceStorage, type SourceArchives } from "./blob";
import type { Database } from "./db/connection";
import { registerComments } from "./features/library/comments";
import { registerSongs } from "./features/library/routes";
import { registerPractice } from "./features/practice/routes";
import { registerSetlists } from "./features/setlists/routes";
import { log } from "./log";

const health = <Status extends string>(status: Status, description: string) => ({
  description,
  content: {
    "application/json": {
      schema: z.object({ status: z.literal(status), version: z.string(), environment: z.string().optional() }),
    },
  },
});
const healthRoute = createRoute({
  method: "get",
  path: "/api/health",
  responses: {
    200: health("ok", "The API and its database answer"),
    503: health("unavailable", "The database does not answer"),
  },
});

function configuredHub(db: Database) {
  const settings = readHubConfig(process.env);
  return settings && createHubSignIn(settings, loginConsumer(db));
}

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

export function createApp(
  db: Database,
  hub: SignIn | undefined = configuredHub(db),
  archives: SourceArchives = sourceArchives(db, sourceStorage()),
) {
  const app = createAuthenticatedApp(hub, sessionStore(db));
  registerSongs(app, db, archives);
  registerComments(app, db);
  registerSetlists(app, db);
  registerPractice(app, db);
  app.doc31("/api/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Utantill", version: "1" },
  });
  // The health check every CSK app serves. version is the release the image was built from, so
  // csk-infra's post-deploy check can wait for a new one. The web app reads environment to decide
  // whether to announce prereleases.
  app.openapi(healthRoute, async (c) => {
    const version = process.env.APP_VERSION ?? "dev";
    const environment = process.env.ENVIRONMENT;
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
