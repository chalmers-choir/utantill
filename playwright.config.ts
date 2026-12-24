import { defineConfig, devices } from "@playwright/test";

const { E2E_ORIGIN: baseURL, E2E_MICROPHONE: microphone } = process.env;
if (!baseURL || !microphone) throw new Error("Run the browser tests with bun run test:e2e");

export default defineConfig({
  testDir: "tests/browser",
  testMatch: "**/*.e2e.ts",
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  // Songs play at their real speed.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    permissions: ["microphone"],
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--use-file-for-fake-audio-capture=" + microphone,
      ],
    },
    // Filming every test for the film strip takes a third of the time. Snapshots show the page too.
    trace: { mode: "retain-on-failure", screenshots: false },
  },
});
