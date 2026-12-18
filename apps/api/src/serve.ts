import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { SignIn } from "./auth/routes";
import { createApp } from "./app";
import type { Database } from "./db/connection";

export function start(
  db: Database,
  hostname: string,
  root = "./apps/web/dist",
  auth?: SignIn,
) {
  const app = createApp(db, auth);
  app.use("/*", serveStatic({ root }));
  app.get("*", serveStatic({ path: root + "/index.html" }));
  serve({ fetch: app.fetch, hostname, port: Number(process.env.API_PORT || 4174) });
}
