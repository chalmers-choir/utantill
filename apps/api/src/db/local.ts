// Matches deploy/compose.dev.yaml. Keep development isolated from deployment credentials.
export const localUrl = "postgres://utantill:development@127.0.0.1:55432/utantill";

// Fixed development credentials for the loopback Garage instance only.
export const localStorageSettings = {
  S3_ENDPOINT: "http://127.0.0.1:59000",
  S3_BUCKET: "utantill-local",
  S3_REGION: "garage",
  S3_ACCESS_KEY_ID: "GK" + "01".repeat(12),
  S3_SECRET_ACCESS_KEY: "02".repeat(32),
};
