import { connect } from "./db/connection";
import { start } from "./serve";

// The Docker image serves an already migrated database: run `npm run db:migrate` first. The app can
// therefore connect as a role that reads and writes rows but cannot change the schema.
start(connect(), "0.0.0.0");
