import type { Database } from "./connection";
import { initializeSongs } from "../features/library/storage";
import { initializePractice } from "../features/practice/storage";

export async function initialize(db: Database) {
  await initializePractice(db);
  await initializeSongs(db);
}
