import { createHubSignIn, readHubConfig } from "./auth/hub";
import { createAuthenticatedApp, type SignIn } from "./auth/routes";
import { createBlobStore, type BlobStore } from "./blob";
import type { Database } from "./db/connection";
import { registerComments } from "./features/library/comments";
import { registerSongs } from "./features/library/routes";
import { registerPractice } from "./features/practice/routes";
import { registerSetlists } from "./features/setlists/routes";

function configuredHub() {
  const settings = readHubConfig(process.env);
  return settings && createHubSignIn(settings);
}

export function createApp(db: Database, hub: SignIn | undefined = configuredHub(), blobs: BlobStore = createBlobStore()) {
  const app = createAuthenticatedApp(hub);
  registerSongs(app, db, blobs);
  registerComments(app, db);
  registerSetlists(app, db);
  registerPractice(app, db);
  app.doc("/api/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Utantill", version: "1" },
  });
  app.get("/api/health", async (c) => {
    await db.execute("SELECT 1 FROM songs LIMIT 1");
    return c.json({ ok: true });
  });
  app.all("/api/*", (c) => c.json({ message: "Not found" }, 404));
  return app;
}
