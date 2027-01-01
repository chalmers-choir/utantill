// Runs the browser tests against the built app, on a disposable database. Arguments go to Playwright.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../apps/api/src/app";
import { createLocalSignIn } from "../apps/api/src/auth/hub";
import { testSourceStorage } from "../apps/api/test/storage";
import { sourceArchives } from "../apps/api/src/blob";
import { connect } from "../apps/api/src/db/connection";
import { setUp } from "../apps/api/src/db/setup";
import { serveWeb } from "../apps/api/src/serve";
import { runtimeSettings } from "../apps/api/src/runtime";
import { createTestDatabase } from "../apps/api/test/database";
import { sungCents } from "../tests/browser/fixtures";

const root = fileURLToPath(new URL("..", import.meta.url));

async function run(command: string[], env = {}) {
  const child = Bun.spawn(command, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ["inherit", "inherit", "inherit"],
  });
  return child.exited;
}

/** A WAV file with a steady tone, which Chromium plays in a loop as the microphone. */
function tone(hz: number) {
  const rate = 48_000;
  // A whole number of periods, so that the loop has no seam.
  const count = Math.round((Math.round(hz * 10) * rate) / hz);
  const wav = Buffer.alloc(44 + count * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + count * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++)
    wav.writeInt16LE(Math.round(12_000 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  return wav;
}

const built = await run(["bun", "run", "build"]);
if (built !== 0) process.exit(built);

const files = await mkdtemp(join(tmpdir(), "utantill-e2e-"));
try {
  const microphone = join(files, "microphone.wav");
  await Bun.write(microphone, tone(440 * 2 ** (sungCents / 1200)));

  const database = await createTestDatabase();
  try {
    const db = connect(database.url);
    await setUp(db, join(root, "apps/api/drizzle"));
    // The port is free to choose, and sign-in only accepts requests from the address it knows.
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null, { status: 503 }) });
    const { origin } = server.url;
    const runtime = runtimeSettings({ NODE_ENV: "test", APP_ORIGIN: origin });
    const app = createApp(
      db,
      runtime.public,
      createLocalSignIn(runtime, "test"),
      sourceArchives(db, testSourceStorage()),
      undefined,
      runtime.origin,
    );
    serveWeb(app, join(root, "apps/web/dist"));
    server.reload({ fetch: app.fetch });

    process.exitCode = await run(["bun", "run", "playwright", "test", ...process.argv.slice(2)], {
      E2E_ORIGIN: origin,
      E2E_MICROPHONE: microphone,
    });
    await server.stop(true);
    await db.$client.end();
  } finally {
    await database.drop();
  }
} finally {
  await rm(files, { recursive: true, force: true });
}
