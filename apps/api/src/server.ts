import { logCrashes } from "@chalmers-choir/logging";
import { reportChecks } from "@chalmers-choir/maintenance/checks";
import { hubStatus, readHubConfig } from "./auth/hub";
import { readS3Settings } from "./blob";
import { connect } from "./db/connection";
import { createFeatureChecks } from "./feature-checks";
import { log } from "./log";
import { start } from "./serve";

logCrashes(log);

// The Docker image serves an already migrated database: run `bun run db:migrate` first. The app can
// therefore connect as a role that reads and writes rows but cannot change the schema.
const { env } = process;
const db = connect();
const server = start(db, "0.0.0.0");

log.info("app.started", {
  features: ["✓ Database", "✓ Source storage (S3)", hubStatus(env)],
});

// The health page in Grafana reads these.
reportChecks(
  createFeatureChecks({
    database: () => db.execute("SELECT 1"),
    storage: new Bun.S3Client(readS3Settings(env)),
    origin: env.APP_ORIGIN,
    issuer: readHubConfig(env)?.expectedIssuer,
  }),
  (result) => log.info("feature.checked", result),
);

async function stop(signal: string) {
  log.info("app.stopping", { signal });
  // Requests that have begun finish before the database closes.
  await server.stop();
  await db.$client.end();
  process.exit(0);
}

process.once("SIGTERM", () => void stop("SIGTERM"));
process.once("SIGINT", () => void stop("SIGINT"));
