import { applicationApi } from "@chalmers-choir/api";
import { fetchWithRequestId } from "@chalmers-choir/logging";
import type { CheckRunner } from "@chalmers-choir/maintenance/checks";
import type { DiagnosticEnvironment } from "@chalmers-choir/maintenance/diagnostics";
import type { ApplicationRuntime, PublicRuntime } from "@chalmers-choir/runtime";
import type { SourceArchives } from "../blob";
import { storageDiagnostics } from "./diagnostics";
import { storageCommands } from "./maintenance";

type VerifyScope = ReturnType<typeof applicationApi>["verifier"];

export type OpsReceiver = {
  runtime: Omit<PublicRuntime, "appId" | "environment"> & { appId: "utantill"; environment: DiagnosticEnvironment };
  verify: ReturnType<VerifyScope>;
  verifyStorageCleanup: ReturnType<VerifyScope>;
  commands: ReturnType<typeof storageCommands>;
  checks: CheckRunner;
  diagnostics: ReturnType<typeof storageDiagnostics>;
};

type VerifierFetch = NonNullable<Parameters<VerifyScope>[1]>["fetch"];

export function createOpsReceiver(
  runtime: ApplicationRuntime,
  env: NodeJS.ProcessEnv,
  checks: CheckRunner,
  storage?: Pick<SourceArchives, "diagnostics" | "cleanup">,
  fetch: VerifierFetch = fetchWithRequestId,
): OpsReceiver | undefined {
  if (runtime.appId !== "utantill" || runtime.mode !== "deployed") return undefined;

  const api = applicationApi(runtime, { env });
  const actual: OpsReceiver["runtime"] = {
    appId: runtime.appId,
    version: runtime.public.version,
    environment: runtime.environment,
  };
  return {
    runtime: actual,
    verify: api.verifier("api:utantill.diagnostics.read", { fetch }),
    verifyStorageCleanup: api.verifier("api:utantill.maintenance.storage-cleanup.run", { fetch }),
    commands: storageCommands(actual, storage),
    checks,
    diagnostics: storageDiagnostics(storage),
  };
}
