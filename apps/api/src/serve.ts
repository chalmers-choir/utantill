import type { ApplicationRuntime } from "@chalmers-choir/runtime";
import { defaultPort } from "./runtime";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";
import type { SourceArchives } from "./blob";
import type { SignIn } from "./auth/routes";
import { createApp } from "./app";
import type { Database } from "./db/connection";
import type { OpsReceiver } from "./ops/receiver";
import { isStorageCleanupRequest } from "./ops/maintenance";

/** Serves the built web app for every path the API doesn't answer. */
export function serveWeb(app: Hono<any>, root: string) {
  app.use(
    "/*",
    serveStatic({
      root,
      // Vite puts a hash of the content in the name of everything in assets, so browsers can keep it.
      onFound: (path, c) =>
        c.header("Cache-Control", path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache"),
    }),
  );
  // Every other GET is a client route: serve the app shell.
  app.get("*", serveStatic({ path: root + "/index.html", onFound: (_, c) => c.header("Cache-Control", "no-cache") }));
}

export function start(
  db: Database,
  runtime: ApplicationRuntime,
  hostname: string,
  root = "./apps/web/dist",
  auth: SignIn | undefined,
  archives: SourceArchives,
  ops?: OpsReceiver,
) {
  const app = createApp(db, runtime.public, auth, archives, ops, runtime.origin);
  serveWeb(app, root);
  return Bun.serve({
    hostname,
    port: runtime.port ?? defaultPort,
    fetch(request, server) {
      // Allow the bounded maintenance execution to report an uncertain timeout before HTTP closes.
      if (isStorageCleanupRequest(request.method, new URL(request.url).pathname)) server.timeout(request, 90);
      return app.fetch(request);
    },
  });
}
