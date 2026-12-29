import { memoryStorage } from "@chalmers-choir/storage";
import { sourceStorage } from "../src/blob";
import { runtimeSettings } from "../src/runtime";

export function testSourceStorage() {
  if (process.env.TEST_SOURCE_GARAGE !== "1") return memoryStorage();
  if (!process.env.S3_BUCKET?.startsWith("fixture-")) throw Error("Use a disposable Garage fixture bucket");
  const env = { ...process.env, NODE_ENV: "test", ENVIRONMENT: "test", APP_ORIGIN: "http://127.0.0.1" };
  return sourceStorage(runtimeSettings(env), env);
}
