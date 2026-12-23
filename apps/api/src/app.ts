import { createHubSignIn, readHubConfig } from "./auth/hub";
import { createAuthenticatedApp, type SignIn } from "./auth/routes";
import { createBlobStore, type BlobStore } from "./blob";
import type { Database } from "./db/connection";
import { readEnv } from "./env";
import { registerComments } from "./features/library/comments";
import { registerSongs } from "./features/library/routes";
import { registerPractice } from "./features/practice/routes";
import { registerSetlists } from "./features/setlists/routes";
import { log } from "./log";

function configuredHub() {
  const settings = readHubConfig(readEnv());
  return settings && createHubSignIn(settings);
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
  hub: SignIn | undefined = configuredHub(),
  blobs: BlobStore = createBlobStore(),
) {
  const app = createAuthenticatedApp(hub);
  registerSongs(app, db, blobs);
  registerComments(app, db);
  registerSetlists(app, db);
  registerPractice(app, db);
  app.doc("/api/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Utantill", version: "1" },
  });
  // The health check every CSK app serves. version is the release the image was built from, so
  // csk-infra's post-deploy check can wait for a new one. The web app reads environment to decide
  // whether to announce prereleases.
  app.get("/api/health", async (c) => {
    const version = process.env.APP_VERSION ?? "dev";
    const environment = process.env.ENVIRONMENT;
    c.header("Cache-Control", "no-store");
    try {
      await withTimeout(db.execute("SELECT 1 FROM songs LIMIT 1"));
    } catch (error) {
      log.error("health.failed", { err: error });
      return c.json({ status: "unavailable", version, environment }, 503);
    }
    return c.json({ status: "ok", version, environment });
  });
  app.all("/api/*", (c) => c.json({ message: "Not found" }, 404));
  return app;
}
