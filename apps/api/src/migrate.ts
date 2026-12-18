import { fileURLToPath } from "node:url";
import { connect } from "./db/connection";
import { setUp } from "./db/setup";

// `bun run db:migrate` from source, and `npm run db:migrate` in the Docker image: applies pending
// migrations, seeds the example into an empty library and exits. A failure exits non-zero.
const migrations = process.env.UTANTILL_MIGRATIONS || fileURLToPath(new URL("../drizzle", import.meta.url));
const db = connect();
try {
  await setUp(db, migrations);
} finally {
  await db.$client.end();
}
