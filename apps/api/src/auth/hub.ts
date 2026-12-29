import { applicationAuth, type ApplicationAuthOptions, type LoginTransaction } from "@chalmers-choir/auth";
import type { ApplicationRuntime } from "@chalmers-choir/runtime";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import { log } from "../log";

export const hubCallbackPath = "/api/auth/callback";

const authPolicy = {
  hub: "optional",
  local: { hub: "optional" },
  sessionLifetimeMs: 12 * 60 * 60 * 1000,
} satisfies ApplicationAuthOptions;

export function authConfiguration(runtime: ApplicationRuntime, env: NodeJS.ProcessEnv) {
  return applicationAuth(runtime, env, authPolicy);
}

// Only the local development entry point and isolated tests call this.
export function createLocalSignIn(
  runtime: ApplicationRuntime,
  nodeEnv: "development" | "test",
  cookieSecret: string = crypto.randomUUID(),
) {
  if (runtime.mode === "deployed" || !runtime.origin) throw Error("Local sign-in requires a loopback origin");
  const auth = applicationAuth(
    runtime,
    { NODE_ENV: nodeEnv, COOKIE_SECRET: cookieSecret },
    { ...authPolicy, cookies: "required" },
  );
  if (!auth.local) throw Error("Local sign-in requires a loopback origin");
  return { local: true as const, issuer: "local" as const, origin: auth.origin.origin, cookies: auth.cookies };
}

export function canEditLibrary(info: Record<string, unknown>) {
  const roles = info["https://chalmerssangkor.se/claims/utantill-roles"];
  return Array.isArray(roles) && roles.includes("utantill-admin");
}

// The name shown on comments, from the profile claims.
export function displayName(info: Record<string, unknown>) {
  for (const claim of ["name", "preferred_username", "nickname", "given_name"]) {
    const value = info[claim];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 100);
  }
  return "Singer";
}

export function createHubSignIn(
  auth: ReturnType<typeof authConfiguration>,
  consumeLogin: (digest: string, expiresAt: number) => Promise<boolean>,
) {
  if (!auth.config) return undefined;
  const hub = auth.signIn({
    callbackPath: hubCallbackPath,
    fetchHub: fetchWithRequestId as NonNullable<Parameters<typeof auth.signIn>[0]["fetchHub"]>,
    allowUnavailableUserInfo: true,
    consumeLogin,
  });
  return {
    begin: hub.begin,
    async finish(search: string, transaction: LoginTransaction) {
      const { identity, claims, profile } = await hub.finish(search, transaction);
      if (!profile) log.warn("auth.roles_unavailable", { reason: "userinfo_unavailable" });
      return {
        identity,
        canEdit: !!profile && canEditLibrary(profile),
        name: displayName({ ...claims, ...profile }),
      };
    },
    issuer: auth.config.expectedIssuer,
    origin: auth.origin.origin,
    cookies: auth.cookies,
  };
}

export type HubSignIn = NonNullable<ReturnType<typeof createHubSignIn>>;
export type LocalSignIn = ReturnType<typeof createLocalSignIn>;
