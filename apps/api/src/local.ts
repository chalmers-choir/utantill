import { fileURLToPath } from "node:url";
import { createLocalSignIn } from "./auth/hub";
import { cleanupAuthOnStartup, sessionStore } from "./auth/sessions";
import { cleanupSourceArchivesOnStartup, sourceArchives, sourceStorage } from "./blob";
import { localUrl, localStorageSettings } from "./db/local";
import { connect } from "./db/connection";
import { setUp } from "./db/setup";
import { start } from "./serve";
import { runtimeSettings } from "./runtime";

// Keep local imports away from deployment buckets, even with a deployment .env.
process.env.ENVIRONMENT = "development";
const runtime = runtimeSettings(process.env, { local: true });
if (runtime.mode !== "local" || !runtime.origin) throw Error("Local development requires a loopback origin");
const db = connect(localUrl);
const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));
// Only this entry point uses the fixed local database and fake singers.
// Local runs migrate on startup; the Docker image leaves that to `db:migrate`.
await setUp(db, fileURLToPath(new URL("../drizzle", import.meta.url)));
const { origin } = runtime;
const archives = sourceArchives(
  db,
  sourceStorage({
    ...localStorageSettings,
    NODE_ENV: "development",
    ENVIRONMENT: runtime.environment,
    APP_ORIGIN: origin,
  }),
);
start(db, runtime, "127.0.0.1", web, createLocalSignIn(origin), archives);
void cleanupSourceArchivesOnStartup(archives);
void cleanupAuthOnStartup(sessionStore(db));
