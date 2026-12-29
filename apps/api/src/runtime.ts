import { applicationRuntime } from "@chalmers-choir/runtime";

export const defaultPort = 4174;

export function runtimeSettings(env: NodeJS.ProcessEnv, { local = false } = {}) {
  if (!local) return applicationRuntime("utantill", env);

  // The local launcher ignores any deployment origin and tier in .env. Derive its
  // loopback origin from the same port setting that the shared parser validates.
  return applicationRuntime(
    "utantill",
    { ...env, ENVIRONMENT: "development", APP_ORIGIN: undefined },
    {
      localOrigin: URL.parse("http://127.0.0.1:" + (env.PORT || defaultPort))?.origin,
    },
  );
}
