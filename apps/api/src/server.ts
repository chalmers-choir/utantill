import { adminToken } from "./app";
import { connect } from "./db/connection";
import { start } from "./serve";

await start(connect(), "0.0.0.0", adminToken());
