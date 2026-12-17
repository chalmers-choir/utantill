import * as oidc from "openid-client";
export const hubCallbackPath = "/api/auth/callback";

/** Reads the CSK Hub Login Client settings. Undefined when none are set. */
export function readHubConfig(env: NodeJS.ProcessEnv) {
  const {
    UTANTILL_HUB_ISSUER,
    UTANTILL_HUB_CLIENT_ID,
    UTANTILL_HUB_CLIENT_SECRET,
    UTANTILL_ORIGIN,
  } = env;
  if (![UTANTILL_HUB_ISSUER, UTANTILL_HUB_CLIENT_ID, UTANTILL_HUB_CLIENT_SECRET].some(Boolean))
    return undefined;
  if (
    !UTANTILL_HUB_ISSUER ||
    !UTANTILL_HUB_CLIENT_ID ||
    !UTANTILL_HUB_CLIENT_SECRET ||
    !UTANTILL_ORIGIN
  ) {
    throw new Error(
      "Set UTANTILL_HUB_ISSUER, UTANTILL_HUB_CLIENT_ID, UTANTILL_HUB_CLIENT_SECRET and UTANTILL_ORIGIN together",
    );
  }

  const issuer = new URL(UTANTILL_HUB_ISSUER);
  const origin = new URL(UTANTILL_ORIGIN);
  const localOrigin =
    origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (
    issuer.protocol !== "https:" ||
    issuer.username ||
    issuer.password ||
    issuer.search ||
    issuer.hash ||
    (origin.protocol !== "https:" && !localOrigin) ||
    origin.href !== `${origin.origin}/`
  ) {
    throw new Error("Use an HTTPS Hub issuer and an HTTPS Utantill origin without a path");
  }
  return {
    bootstrapEmail: env.UTANTILL_BOOTSTRAP_EDITOR_EMAIL?.trim().toLowerCase(),
    issuer,
    expectedIssuer: UTANTILL_HUB_ISSUER,
    origin,
    clientId: UTANTILL_HUB_CLIENT_ID,
    clientSecret: UTANTILL_HUB_CLIENT_SECRET,
  };
}

export type HubConfig = NonNullable<ReturnType<typeof readHubConfig>>;
export type SignInTransaction = { verifier: string; state: string; nonce: string };

export function canEditLibrary(info: Record<string, unknown>, bootstrapEmail?: string) {
  const roles = info["https://chalmerssangkor.se/claims/utantill-roles"];
  if (roles !== undefined) return Array.isArray(roles) && roles.includes("utantill-admin");

  // Only deployments waiting for the Hub role claim may opt into a fallback.
  return (
    !!bootstrapEmail &&
    info.email_verified === true &&
    typeof info.email === "string" &&
    info.email.toLowerCase() === bootstrapEmail
  );
}

// The name shown on comments, from the profile claims.
export function displayName(info: Record<string, unknown>) {
  for (const claim of ["name", "preferred_username", "nickname", "given_name"]) {
    const value = info[claim];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 100);
  }
  return "Singer";
}

export function createHubSignIn(settings: HubConfig) {
  const redirectUri = new URL(hubCallbackPath, settings.origin).href;
  let discovery: Promise<oidc.Configuration> | undefined;

  function discover() {
    discovery ??= oidc
      .discovery(
        settings.issuer,
        settings.clientId,
        { token_endpoint_auth_method: "client_secret_basic" },
        oidc.ClientSecretBasic(settings.clientSecret),
        { timeout: 10, execute: [oidc.enableNonRepudiationChecks] },
      )
      .then((config) => {
        if (config.serverMetadata().issuer !== settings.expectedIssuer)
          throw new Error("CSK Hub discovery issuer mismatch");
        return config;
      })
      .catch((error: unknown) => {
        discovery = undefined;
        throw error;
      });
    return discovery;
  }

  async function begin() {
    const config = await discover();
    const transaction: SignInTransaction = {
      verifier: oidc.randomPKCECodeVerifier(),
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
    };
    const authorization = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: settings.bootstrapEmail ? "openid profile email" : "openid profile",
      code_challenge: await oidc.calculatePKCECodeChallenge(transaction.verifier),
      code_challenge_method: "S256",
      state: transaction.state,
      nonce: transaction.nonce,
    });
    return { authorization, transaction };
  }

  async function finish(search: string, transaction: SignInTransaction) {
    const callback = new URL(redirectUri);
    callback.search = search;
    const config = await discover();
    const tokens = await oidc.authorizationCodeGrant(config, callback, {
      pkceCodeVerifier: transaction.verifier,
      expectedState: transaction.state,
      expectedNonce: transaction.nonce,
    });
    const claims = tokens.claims();
    if (!claims?.sub) throw new Error("Missing Hub subject");
    // Hub releases roles via UserInfo. Bind the response to the verified ID token.
    // The ID token establishes singer identity even if role lookup is unavailable.
    const info = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub).catch(() => undefined);
    const canEdit = !!info && canEditLibrary(info, settings.bootstrapEmail);
    return { subject: claims.sub, canEdit, name: displayName({ ...claims, ...info }) };
  }

  return {
    begin,
    finish,
    issuer: settings.expectedIssuer,
    origin: settings.origin.origin,
    cookieSecret: settings.clientSecret,
  };
}

export type HubSignIn = ReturnType<typeof createHubSignIn>;
