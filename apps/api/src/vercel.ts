import { createApp, adminToken } from "./app";
import { connect } from "./db/connection";

export const { fetch } = createApp(connect(), adminToken());
