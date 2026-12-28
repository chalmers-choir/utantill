import { memoryStorage } from "@chalmers-choir/storage";
import { sourceStorage } from "../src/blob";

export function testSourceStorage() {
  if (process.env.TEST_SOURCE_GARAGE !== "1") return memoryStorage();
  if (!process.env.S3_BUCKET?.startsWith("fixture-")) throw Error("Use a disposable Garage fixture bucket");
  return sourceStorage({ ...process.env, ENVIRONMENT: "test", APP_ORIGIN: "http://127.0.0.1" });
}
