import { answers, type Check } from "@chalmers-choir/maintenance/checks";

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
  storage: Pick<Bun.S3Client, "list">;
  origin?: string;
  issuer?: string;
}): Check[] {
  return [
    { feature: "database", run: database },
    // Through the proxy, as a singer would.
    { feature: "public-address", run: origin ? answers(new URL("/api/health", origin)) : undefined },
    { feature: "storage", run: () => storage.list({ maxKeys: 1 }) },
    {
      feature: "hub-sign-in",
      run: issuer ? answers(`${issuer}/.well-known/openid-configuration`) : undefined,
    },
  ];
}
