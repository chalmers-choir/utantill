import { fileURLToPath } from "node:url";
import { pruneExpiredAuth } from "./auth/sessions";
import { sourceArchives, sourceStorage } from "./blob";
import { localUrl, localStorageSettings } from "./db/local";
import { connect } from "./db/connection";
import { setUp } from "./db/setup";
import { start } from "./serve";

// Keep local imports away from deployment buckets, even with a deployment .env.
process.env.ENVIRONMENT = "development";
const db = connect(localUrl);
const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));
// Only this entry point uses the fixed local database and fake singers.
// Local runs migrate on startup; the Docker image leaves that to `db:migrate`.
await setUp(db, fileURLToPath(new URL("../drizzle", import.meta.url)));
await pruneExpiredAuth(db);
const origin = "http://127.0.0.1:" + (process.env.PORT || 4174);
const archives = sourceArchives(
  db,
  sourceStorage({ ...localStorageSettings, ENVIRONMENT: "development", APP_ORIGIN: origin }),
);
start(
  db,
  "127.0.0.1",
  web,
  {
    local: true,
    issuer: "local",
    origin,
    cookieSecret: crypto.randomUUID(),
  },
  archives,
);
