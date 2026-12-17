import { fileURLToPath } from "node:url";
import { connect } from "./connection";
import { setUp } from "./setup";

const db = connect();
try {
  await setUp(db, fileURLToPath(new URL("../../drizzle", import.meta.url)));
} finally {
  await db.$client.end();
}
