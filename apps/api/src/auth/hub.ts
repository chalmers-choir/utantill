import {
  createHubSignIn as sharedHubSignIn,
  readHubConfig,
  remoteLogoutVerifier,
  type HubConfig,
  type LoginTransaction,
} from "@chalmers-choir/auth";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import type { Database } from "../db/connection";
import { log } from "../log";
import { consumeLogin } from "./sessions";

export { readHubConfig };
export const hubCallbackPath = "/api/auth/callback";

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

export function createHubSignIn(settings: HubConfig, db: Database) {
  const hub = sharedHubSignIn(settings, {
    callbackPath: hubCallbackPath,
    fetchHub: fetchWithRequestId as NonNullable<Parameters<typeof sharedHubSignIn>[1]["fetchHub"]>,
    consumeLogin: (digest, expiry) => consumeLogin(db, digest, expiry),
    allowUnavailableUserInfo: true,
  });
  let verifyLogout: ReturnType<typeof remoteLogoutVerifier> | undefined;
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
    async logoutVerifier() {
      if (!verifyLogout) {
        const metadata = (await hub.discover()).serverMetadata();
        if (!metadata.jwks_uri || !metadata.id_token_signing_alg_values_supported)
          throw new Error("Hub logout signing metadata unavailable");
        verifyLogout = remoteLogoutVerifier(
          settings,
          metadata.jwks_uri,
          metadata.id_token_signing_alg_values_supported,
          fetchWithRequestId as typeof fetch,
        );
      }
      return verifyLogout;
    },
    issuer: settings.expectedIssuer,
    origin: settings.origin.origin,
    cookieSecret: settings.cookieSecret,
  };
}

export type HubSignIn = ReturnType<typeof createHubSignIn>;

export function hubStatus(env: NodeJS.ProcessEnv) {
  const missing = ["OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "APP_ORIGIN", "COOKIE_SECRET"].filter(
    (name) => !env[name],
  );
  return missing.length ? "✗ Hub sign-in missing " + missing.join(", ") : "✓ Hub sign-in";
}
