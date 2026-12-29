import { createLocalSignIn } from "../src/auth/hub";
import { runtimeSettings } from "../src/runtime";

export function testLocalSignIn(origin: string, secret?: string) {
  return createLocalSignIn(runtimeSettings({ NODE_ENV: "test", APP_ORIGIN: origin }), "test", secret);
}
