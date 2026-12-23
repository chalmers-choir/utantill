import { hubStatus } from "./auth/hub";
import { connect } from "./db/connection";
import { readEnv } from "./env";
import { log } from "./log";
import { start } from "./serve";

// The Docker image serves an already migrated database: run `bun run db:migrate` first. The app can
// therefore connect as a role that reads and writes rows but cannot change the schema.
start(connect(), "0.0.0.0");

log.info("api.started", {
  features: ["✓ Database", "✓ Source storage (S3)", hubStatus(readEnv())],
});
