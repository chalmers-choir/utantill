import { connect } from "./db/connection";
import { start } from "./serve";

// The Docker image: migrate on startup, then serve.
await start(connect(), "0.0.0.0", process.env.UTANTILL_MIGRATIONS || "./drizzle");
