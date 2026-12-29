import { logCrashes } from "@chalmers-choir/logging";
import { reportChecks } from "@chalmers-choir/maintenance/checks";
import { authConfiguration, createHubSignIn } from "./auth/hub";
import { cleanupAuthOnStartup, sessionStore } from "./auth/sessions";
import { cleanupSourceArchivesOnStartup, sourceArchives, sourceStorage } from "./blob";
import { connect } from "./db/connection";
import { createFeatureChecks } from "./feature-checks";
import { log } from "./log";
import { start } from "./serve";

logCrashes(log);

// The Docker image serves an already migrated database: run `bun run db:migrate` first. The app can
// therefore connect as a role that reads and writes rows but cannot change the schema.
const { env } = process;
const auth = authConfiguration(env);
const db = connect();
const archives = sourceArchives(db, sourceStorage(env));
const sessions = sessionStore(db);
const server = start(db, "0.0.0.0", undefined, createHubSignIn(auth, sessions.consumeLogin), archives);

log.info("app.started", {
  features: ["✓ Database", "✓ Source storage (S3)", auth.status],
});

// The health page in Grafana reads these.
reportChecks(
  createFeatureChecks({
    database: () => db.execute("SELECT 1"),
    storage: archives.check,
    origin: auth.origin?.origin,
    issuer: auth.config?.expectedIssuer,
  }),
  (result) => log.info("feature.checked", result),
);

// Reclaim expired uploads and auth records without delaying startup or scheduling workers.
const storageCleanup = cleanupSourceArchivesOnStartup(archives);
const authCleanup = cleanupAuthOnStartup(sessions);

async function stop(signal: string) {
  log.info("app.stopping", { signal });
  // Requests that have begun finish before the database closes.
  await server.stop();
  await Promise.all([authCleanup, storageCleanup]);
  await db.$client.end();
  process.exit(0);
}

process.once("SIGTERM", () => void stop("SIGTERM"));
process.once("SIGINT", () => void stop("SIGINT"));
