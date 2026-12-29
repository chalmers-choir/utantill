import { answers, type Check } from "@chalmers-choir/maintenance/checks";

const reuseMs = 15_000;

/**
 * Whether Utantill can use what its features need, for the health page in Grafana. A feature
 * without its settings is reported as turned off.
 */
export function createFeatureChecks({
  database,
  storage,
  origin,
  issuer,
}: {
  database: () => PromiseLike<unknown>;
  storage: () => Promise<void>;
  origin?: string;
  issuer?: string;
}): Check[] {
  return [
    { feature: "database", run: database, reuseMs },
    // Through the proxy, as a singer would.
    { feature: "public-address", run: origin ? answers(new URL("/api/health", origin)) : undefined, reuseMs },
    { feature: "storage", run: storage, reuseMs },
    {
      feature: "hub-sign-in",
      run: issuer ? answers(`${issuer}/.well-known/openid-configuration`) : undefined,
      reuseMs,
    },
  ];
}
