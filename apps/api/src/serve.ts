import { serveStatic } from "@hono/node-server/serve-static";
import type { SignIn } from "./auth/routes";
import { createApp } from "./app";
import type { Database } from "./db/connection";
import { readEnv } from "./env";

export function start(db: Database, hostname: string, root = "./apps/web/dist", auth?: SignIn) {
  const app = createApp(db, auth);
  app.use("/*", serveStatic({ root }));
  // Every other GET is a client route: serve the app shell.
  app.get("*", serveStatic({ path: root + "/index.html" }));
  return Bun.serve({ fetch: app.fetch, hostname, port: Number(readEnv().PORT || 4174) });
}
