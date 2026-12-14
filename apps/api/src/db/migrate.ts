import { connect } from "./connection";
import { initialize } from "./initialize";

const db = connect();
try {
  await initialize(db);
} finally {
  await db.$client.end();
}
