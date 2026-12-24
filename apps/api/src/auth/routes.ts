import { createHash } from "node:crypto";
import { requestLogger } from "@chalmers-choir/logging/hono";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { compress } from "hono/compress";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { log } from "../log";
import { hubCallbackPath, type HubSignIn, type SignInTransaction } from "./hub";

const lifetime = 12 * 60 * 60;
// `name` is the display name for comments. Sessions issued before it existed lack it.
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
  const secure = hub?.origin.startsWith("https:") ?? false;
  const options = { httpOnly: true, secure, sameSite: "Lax", path: "/" } as const;
  const prefix = secure ? "__Host-utantill-" : "utantill-";
  const session = prefix + "session";
  const login = prefix + "login";
  // Bind signatures to the cookie purpose and client configuration.
  const key = (name: string) => JSON.stringify(["roles-v2", name, hub?.origin, hub?.issuer, hub?.cookieSecret]);

  async function read<T extends { expires: number }>(c: Context, name: string) {
    if (!hub) return;
    const value = await getSignedCookie(c, key(name), name);
    if (!value) return;
    const data = JSON.parse(value) as T;
    return data.expires > Date.now() ? data : undefined;
  }

  app.use("/api/*", async (c, next) => {
    const { path, method } = c.req;
    // Song data depends on who asks, so no response may be shared.
    c.header("Cache-Control", "private, no-store");
    const user = await read<Session>(c, session);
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
    const user = await read<Session>(c, session);
    return c.json({ enabled: !!hub, local, user: user ?? null });
  });

  async function signIn(c: Context, issuer: string, subject: string, canEdit: boolean, name: string) {
    const singer = createHash("sha256")
      .update(JSON.stringify([issuer, subject]))
      .digest("hex");
    const user: Session = { singer, canEdit, name, expires: Date.now() + lifetime * 1000 };
    await setSignedCookie(c, session, JSON.stringify(user), key(session), {
      ...options,
      maxAge: lifetime,
    });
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
    if (!hub || local) return c.text("CSK Hub login is not configured.", 503);
    try {
      const { authorization, transaction } = await hub.begin();
      await setSignedCookie(
        c,
        login,
        JSON.stringify({
          ...transaction,
          expires: Date.now() + 600_000,
        }),
        key(login),
        { ...options, maxAge: 600 },
      );
      return c.redirect(authorization.href);
    } catch (error) {
      log.error("auth.sign_in_failed", { method: "hub", reason: "start_failed", err: error });
      return c.redirect("/?login=failed");
    }
  });

  app.openapi(callbackRoute, async (c) => {
    const transaction = await read<SignInTransaction & { expires: number }>(c, login);
    deleteCookie(c, login, options);
    if (!hub || local) return c.redirect("/?login=failed");
    if (!transaction) {
      log.warn("auth.sign_in_failed", { method: "hub", reason: "expired" });
      return c.redirect("/?login=failed");
    }
    const { search, searchParams } = new URL(c.req.url);
    try {
      const { subject, canEdit, name } = await hub.finish(search, transaction);
      return await signIn(c, hub.issuer, subject, canEdit, name);
    } catch (error) {
      const failure = { method: "hub", err: error };
      // A visitor can cause the first two. The rest needs a look.
      if (searchParams.get("state") !== transaction.state)
        log.warn("auth.sign_in_failed", { ...failure, reason: "state_mismatch" });
      else if (searchParams.has("error")) log.warn("auth.sign_in_failed", { ...failure, reason: "refused_by_hub" });
      else log.error("auth.sign_in_failed", { ...failure, reason: "exchange_failed" });
      return c.redirect("/?login=failed");
    }
  });

  app.openapi(logoutRoute, (c) => {
    deleteCookie(c, session, options);
    deleteCookie(c, login, options);
    return c.redirect("/", 303);
  });
  return app;
}
