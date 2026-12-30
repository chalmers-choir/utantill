import {
  createRemoteCommands,
  type RemoteCommand,
  type RemoteCommandRuntime,
} from "@chalmers-choir/maintenance/commands";
import type { SourceArchives } from "../blob";
import { log } from "../log";

export const storageCleanupRoute = "/maintenance/storage-cleanup";
export const storageCleanupPath = "/api/ops" + storageCleanupRoute;

export function isStorageCleanupRequest(method: string, path: string) {
  return method === "POST" && path === storageCleanupPath;
}

/** Expose only the app's bounded managed-file cleanup, never the CLI or arbitrary storage actions. */
export function storageCommands(runtime: RemoteCommandRuntime, storage?: Pick<SourceArchives, "cleanup">) {
  const registrations: RemoteCommand[] = storage
    ? [
        {
          id: "storage-cleanup",
          group: "Storage",
          label: "Clean up managed storage",
          change: "Reclaims eligible managed source archive files in bounded batches.",
          effect: "write",
          destructive: true,
          environments: ["development", "staging", "production"],
          parameters: [],
          metricKeys: ["deleted", "failed"],
          async run() {
            const { deleted, failed } = await storage.cleanup();
            return {
              outcome: failed === 0 ? "succeeded" : deleted > 0 ? "partial" : "failed",
              values: { deleted, failed },
            };
          },
        },
      ]
    : [];
  return createRemoteCommands(runtime, registrations, {
    audit(event) {
      log.audit(event.phase === "started" ? "ops.maintenance_started" : "ops.maintenance_reported", {
        commandId: event.commandId,
        commandRequestId: event.requestId,
        verifiedServiceId: event.verifiedServiceId,
        assertedActorId: event.assertedActorId,
        effect: event.effect,
        ...(event.phase === "reported" && { outcome: event.outcome }),
      });
    },
  });
}
