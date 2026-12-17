import { fileURLToPath } from "node:url";
import { localUrl } from "./db/local";
import { connect } from "./db/connection";
import { start } from "./serve";

const db = connect(localUrl);
const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));
// Only this entry point uses the fixed local database and fake singers.
const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));
await start(db, "127.0.0.1", migrations, web, {
  local: true,
  issuer: "local",
  origin: "http://127.0.0.1:" + (process.env.API_PORT || 4174),
  cookieSecret: crypto.randomUUID(),
});
