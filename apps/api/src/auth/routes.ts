import { createHash } from "node:crypto";
import { createAuthCookies, cookieSessions, isLoginTransaction } from "@chalmers-choir/auth";
import { requestLogger } from "@chalmers-choir/logging/hono";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { compress } from "hono/compress";
import { log } from "../log";
import { hubCallbackPath, type HubSignIn } from "./hub";

// Keep existing stateless sessions for the initial shared-auth adoption.
export type Session = { singer: string; expires: number; canEdit?: boolean; name?: string };
export type AppEnv = { Variables: { user?: Session } };
export type Api = OpenAPIHono<AppEnv>;
export const userOf = (c: Context<AppEnv>) => c.get("user");

export type SignIn =
  | HubSignIn
  | {
      local: true;
      issuer: "local";
      origin: string;
      cookieSecret: string;
    };

const sessionRoute = createRoute({
  method: "get",
  path: "/api/auth/session",
  responses: {
    200: {
      description: "Whether sign-in is available, and who is signed in",
      content: {
        "application/json": {
          schema: z.object({
            enabled: z.boolean(),
            local: z.boolean(),
            user: z
              .object({
                singer: z.string(),
                expires: z.number(),
                canEdit: z.boolean().optional(),
                name: z.string().optional(),
              })
              .nullable(),
          }),
        },
      },
    },
  },
});
const loginRoute = createRoute({
  method: "get",
  path: "/api/auth/login",
  responses: {
    302: { description: "To CSK Hub, or to /?login=failed when Hub can't be reached" },
    503: { description: "Sign-in with CSK Hub is not configured" },
  },
});
const callbackRoute = createRoute({
  method: "get",
  path: hubCallbackPath,
  responses: { 302: { description: "Signed in, or to /?login=failed" } },
});
const logoutRoute = createRoute({
  method: "post",
  path: "/api/auth/logout",
  responses: {
    303: { description: "Signed out" },
    403: {
      description: "The request came from another origin",
      content: { "application/json": { schema: z.object({ message: z.string() }) } },
    },
  },
});

type SessionData = Omit<Session, "expires">;
function isSessionData(value: unknown): value is SessionData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<SessionData>;
  return (
    typeof data.singer === "string" &&
    /^[a-f0-9]{64}$/.test(data.singer) &&
    typeof data.canEdit === "boolean" &&
    typeof data.name === "string" &&
    data.name.length <= 100
  );
}

export function createAuthenticatedApp(hub?: SignIn) {
  const app: Api = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const issue = result.error.issues[0];
        return c.json({ message: `Invalid request: ${issue?.path.join(".")} ${issue?.message}` }, 400);
      }
    },
  });
  app.use("/api/*", requestLogger(log));
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    log.error("request.failed", { err: error });
    return c.text("Internal Server Error", 500);
  });
  app.use(compress());
  app.use("*", async (c, next) => {
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "same-origin");
    c.header("Permissions-Policy", "microphone=(self), camera=(), geolocation=()");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    await next();
  });
  const local = !!hub && "local" in hub;
  const cookies =
    hub && createAuthCookies({ origin: new URL(hub.origin), repository: "utantill", cookieSecret: hub.cookieSecret });
  const sessions = cookies && cookieSessions(cookies, isSessionData);
  const cookieHeader = (c: Context) => c.req.header("Cookie");
  const sessionValue = (c: Context) => cookies?.read("session", cookieHeader(c));

  async function readSession(c: Context): Promise<Session | undefined> {
    const row = await sessions?.read(sessionValue(c));
    if (!row) return undefined;
    return { singer: row.data.singer, canEdit: row.data.canEdit, name: row.data.name, expires: row.expiresAt };
  }

  app.use("/api/*", async (c, next) => {
    const { path, method } = c.req;
    // Song data depends on who asks, so no response may be shared.
    c.header("Cache-Control", "private, no-store");
    if (method === "GET" && (path === "/api/health" || path === "/api/openapi.json")) return next();
    const user = await readSession(c);
    c.set("user", user);
    // Public reads filter by visibility themselves.
    if (
      method === "GET" &&
      (/^\/api\/songs(?:\/[^/]+)?$/.test(path) || path === "/api/health" || path === "/api/openapi.json")
    )
      return next();

    const origin = c.req.header("Origin");
    const vite = local && (origin === "http://127.0.0.1:5173" || origin === "http://localhost:5173");
    if (method !== "GET" && hub && origin !== hub.origin && !vite)
      return c.json({ message: "Invalid request origin." }, 403);
    if (path.startsWith("/api/auth/")) return next();

    if (!user) return c.json({ message: "Sign in with CSK Hub." }, 401);
    // Singers may comment. Every other library or setlist change is for editors.
    const editing =
      method !== "GET" &&
      ((/^\/api\/songs(?:\/|$)/.test(path) && !/^\/api\/songs\/[^/]+\/comments$/.test(path)) ||
        /^\/api\/setlists(?:\/|$)/.test(path));
    if (editing && user.canEdit !== true)
      return c.json({ message: "Editing the song library requires utantill-admin." }, 403);
    // A stale tab must never read or save another account's takes after a switch.
    if (path.startsWith("/api/practice/") && path.split("/")[3] !== user.singer)
      return c.json({ message: "This history belongs to another account." }, 403);
    return next();
  });

  app.openapi(sessionRoute, async (c) => {
    return c.json({ enabled: !!hub, local, user: userOf(c) ?? null });
  });

  async function signIn(c: Context, issuer: string, subject: string, canEdit: boolean, name: string) {
    if (!sessions) throw new Error("Missing session configuration");
    const singer = createHash("sha256")
      .update(JSON.stringify([issuer, subject]))
      .digest("hex");
    const started = await sessions.start({ singer, canEdit, name });
    c.header("Set-Cookie", started.cookie, { append: true });
    log.audit("auth.signed_in", { method: local ? "local" : "hub", actorId: singer, canEdit });
    return c.redirect("/");
  }

  // Only exists in local development, so the OpenAPI document leaves it out.
  if (local) {
    app.post("/api/auth/dev/sign-in", async (c) => {
      const { singer } = await c.req.parseBody();
      if (singer !== "alice" && singer !== "bob") return c.text("Choose a local singer.", 400);
      return signIn(c, hub.issuer, singer, singer === "alice", singer === "alice" ? "Local Alice" : "Local Bob");
    });
  }

  app.openapi(loginRoute, async (c) => {
    if (!hub || local || !cookies) return c.text("CSK Hub login is not configured.", 503);
    try {
      const { authorization, transaction } = await hub.begin();
      c.header("Set-Cookie", cookies.set("login", cookies.seal("login", transaction)));
      return c.redirect(authorization.href);
    } catch {
      log.error("auth.sign_in_failed", { method: "hub", reason: "start_failed" });
      return c.redirect("/?login=failed");
    }
  });

  app.openapi(callbackRoute, async (c) => {
    if (!hub || local || !cookies) return c.redirect("/?login=failed");
    const transaction = cookies.open("login", cookies.read("login", cookieHeader(c)), isLoginTransaction)?.data;
    c.header("Set-Cookie", cookies.clear("login"), { append: true });
    if (!transaction) {
      log.warn("auth.sign_in_failed", { method: "hub", reason: "expired" });
      return c.redirect("/?login=failed");
    }
    const { search, searchParams } = new URL(c.req.url);
    try {
      const { subject, canEdit, name } = await hub.finish(search, transaction);
      return await signIn(c, hub.issuer, subject, canEdit, name);
    } catch {
      const failure = { method: "hub" };
      // A visitor can cause the first two. The rest needs a look.
      if (searchParams.get("state") !== transaction.state)
        log.warn("auth.sign_in_failed", { ...failure, reason: "state_mismatch" });
      else if (searchParams.has("error")) log.warn("auth.sign_in_failed", { ...failure, reason: "refused_by_hub" });
      else log.error("auth.sign_in_failed", { ...failure, reason: "exchange_failed" });
      return c.redirect("/?login=failed");
    }
  });

  app.openapi(logoutRoute, async (c) => {
    if (cookies && sessions) {
      const cleared = await sessions.end();
      c.header("Set-Cookie", cleared, { append: true });
      c.header("Set-Cookie", cookies.clear("login"), { append: true });
      const user = userOf(c);
      if (user) log.audit("auth.signed_out", { method: local ? "local" : "hub", actorId: user.singer });
    }
    return c.redirect("/", 303);
  });

  return app;
}
