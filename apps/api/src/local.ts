import { fileURLToPath } from "node:url";
import { localUrl } from "./db/local";
import { connect } from "./db/connection";
import { start } from "./serve";

const db = connect(localUrl);
const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));
await start(db, "127.0.0.1", process.env.ADMIN_TOKEN, web);
