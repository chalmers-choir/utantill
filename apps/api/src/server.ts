import { logCrashes } from "@chalmers-choir/logging";
import { createCheckRunner, reportChecks } from "@chalmers-choir/maintenance/checks";
import { authConfiguration, createHubSignIn } from "./auth/hub";
import { cleanupAuthOnStartup, sessionStore } from "./auth/sessions";
import { cleanupSourceArchivesOnStartup, sourceArchives, sourceStorage } from "./blob";
import { connect } from "./db/connection";
import { createFeatureChecks } from "./feature-checks";
import { configureLog, log } from "./log";
import { createOpsReceiver } from "./ops/receiver";
import { start } from "./serve";
import { runtimeSettings } from "./runtime";

logCrashes(log);

// The Docker image serves an already migrated database: run `bun run db:migrate` first. The app can
// therefore connect as a role that reads and writes rows but cannot change the schema.
const { env } = process;
const runtime = runtimeSettings(env);
if (runtime.mode !== "deployed") throw Error("Server requires deployed runtime settings");
configureLog(runtime.public);
const auth = authConfiguration(runtime, env);
const objects = sourceStorage(runtime, env);
const db = connect();
const archives = sourceArchives(db, objects);
const sessions = sessionStore(db);
const checks = createCheckRunner(
  createFeatureChecks({
    database: () => db.execute("SELECT 1"),
    storage: archives.check,
    origin: runtime.origin,
    issuer: auth.config?.expectedIssuer,
  }),
);
const ops = createOpsReceiver(runtime, auth.config?.expectedIssuer, checks, archives);
const server = start(db, runtime, "0.0.0.0", undefined, createHubSignIn(auth, sessions.consumeLogin), archives, ops);

log.info("app.started", {
  features: ["✓ Database", "✓ Source storage (S3)", auth.status],
});

// The health page in Grafana reads these.
const stopChecks = reportChecks(checks, (result) => log.info("feature.checked", result));

// Reclaim expired uploads and auth records without delaying startup or scheduling workers.
const storageCleanup = cleanupSourceArchivesOnStartup(archives);
const authCleanup = cleanupAuthOnStartup(sessions);

async function stop(signal: string) {
  log.info("app.stopping", { signal });
  stopChecks();
  // Requests that have begun finish before the database closes.
  await server.stop();
  await Promise.all([authCleanup, storageCleanup]);
  await db.$client.end();
  process.exit(0);
}

process.once("SIGTERM", () => void stop("SIGTERM"));
process.once("SIGINT", () => void stop("SIGINT"));
