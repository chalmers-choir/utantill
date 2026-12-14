import { OpenAPIHono } from "@hono/zod-openapi";
import type { Database } from "./db/connection";
import { registerSongs } from "./features/library/routes";
import { registerPractice } from "./features/practice/routes";

export function createApp(db: Database, adminToken?: string) {
  const app = new OpenAPIHono();
  registerSongs(app, db, adminToken);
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

export function adminToken() {
  const token = process.env.ADMIN_TOKEN;
  if (!token?.trim()) throw new Error("ADMIN_TOKEN is required");
  return token;
}
