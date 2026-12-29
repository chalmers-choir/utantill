import { createServiceVerifier } from "@chalmers-choir/api";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import type { CheckRunner } from "@chalmers-choir/maintenance/checks";
import type { DiagnosticEnvironment } from "@chalmers-choir/maintenance/diagnostics";
import type { ApplicationRuntime, PublicRuntime } from "@chalmers-choir/runtime";
import type { SourceArchives } from "../blob";
import { storageDiagnostics } from "./diagnostics";

export type OpsReceiver = {
  runtime: Omit<PublicRuntime, "appId" | "environment"> & { appId: "utantill"; environment: DiagnosticEnvironment };
  verify: ReturnType<typeof createServiceVerifier>;
  checks: CheckRunner;
  diagnostics: ReturnType<typeof storageDiagnostics>;
};

type VerifierFetch = NonNullable<Parameters<typeof createServiceVerifier>[1]>["fetch"];

export function createOpsReceiver(
  runtime: ApplicationRuntime,
  issuer: string | undefined,
  checks: CheckRunner,
  storage?: Pick<SourceArchives, "diagnostics">,
  fetch: VerifierFetch = fetchWithRequestId,
): OpsReceiver | undefined {
  if (runtime.appId !== "utantill" || runtime.mode !== "deployed" || !issuer) return undefined;

  // The issuer has already been validated by the Hub sign-in configuration. The receiver uses
  // the exact environment's public origin and Hub-granted scope, never a browser cookie.
  const verify = createServiceVerifier(
    {
      issuer,
      resource: runtime.origin,
      scope: "api:utantill.diagnostics.read",
    },
    { fetch },
  );
  return {
    runtime: { appId: runtime.appId, version: runtime.public.version, environment: runtime.environment },
    verify,
    checks,
    diagnostics: storageDiagnostics(storage),
  };
}
