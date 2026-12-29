import { type Command, maintenance, targetLabel } from "@chalmers-choir/maintenance";
import { SQL } from "bun";
import { sessionStore } from "./apps/api/src/auth/sessions";
import { sourceArchives, sourceStorage } from "./apps/api/src/blob";
import { listKeys, storageUsage } from "./apps/api/src/blob/usage";
import { connect } from "./apps/api/src/db/connection";
import { runtimeSettings } from "./apps/api/src/runtime";

const { env } = process;

async function health() {
  const port = Number(env.PORT || 4174);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error();
  const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (response.status !== 200) throw new Error();
  console.log("API health endpoint returned HTTP 200.");
}

async function database() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error();
  const db = new SQL(url, { max: 1, connectionTimeout: 5 });
  try {
    await db`select 1 from public.sources, public.songs, public.storage_file, public.auth_session, public.auth_login, public.auth_logout limit 0`;
    console.log("Source, song, file and authentication tables are readable. Migration history was not checked.");
  } finally {
    await db.close();
  }
}

async function storage() {
  const keys = await listKeys(sourceStorage(runtimeSettings(env), env));
  const db = connect();
  try {
    const { sources, takes, untracked, missing } = await storageUsage(db, keys);
    const mb = (bytes: number) => (bytes / 1e6).toFixed(1) + " MB";
    console.log(
      [
        `Source archives: ${sources.count}, ${mb(sources.bytes)}. ${sources.unused} no longer used by a song.`,
        `Takes: ${takes.count}, ${mb(takes.bytes)} in PostgreSQL.`,
        `Managed objects without a registry row: ${untracked.length}.`,
        `Rows without a bucket object: ${missing.length}.`,
        ...untracked.map((key) => "  untracked " + key),
        ...missing.map((key) => "  missing " + key),
      ].join("\n"),
    );
    if (missing.length) throw new Error();
  } finally {
    await db.$client.end();
  }
}

async function cleanupStorage() {
  const objects = sourceStorage(runtimeSettings(env), env);
  const db = connect();
  try {
    const { deleted, failed } = await sourceArchives(db, objects).cleanup();
    console.log(`Expired files deleted: ${deleted}. Failed: ${failed}.`);
    return failed ? 1 : 0;
  } finally {
    await db.$client.end();
  }
}

async function cleanupAuth() {
  const db = connect();
  try {
    const { sessions, logins, logouts } = await sessionStore(db).cleanup();
    console.log(`Expired records deleted: ${sessions} sessions, ${logins} logins, ${logouts} logout events.`);
  } finally {
    await db.$client.end();
  }
}

function migrations() {
  console.log(
    "Check the migrate service logs and exit status for this release in Portainer. " +
      "Redeploy the reviewed stack to run bun run db:migrate before startup. An empty library also receives an example song. " +
      "Keep database owner credentials in migrate only.",
  );
}

const commands: Command[] = [
  {
    group: "Diagnostics",
    id: "health",
    label: "Check API health",
    effect: "read",
    run: health,
  },
  {
    group: "Database",
    id: "db check",
    label: "Check table access",
    effect: "read",
    run: database,
  },
  {
    group: "Database",
    id: "db migration-help",
    label: "Show migration instructions",
    effect: "read",
    run: migrations,
  },
  {
    group: "Storage",
    id: "storage check",
    label: "Report storage use and lost archives",
    effect: "read",
    run: storage,
  },
  {
    group: "Storage",
    id: "storage cleanup",
    label: "Remove expired files",
    effect: "write",
    change: "Delete expired managed files",
    run: cleanupStorage,
  },
  {
    group: "Auth",
    id: "auth cleanup",
    label: "Remove expired auth records",
    effect: "write",
    change: "Delete expired sessions, login and logout records",
    run: cleanupAuth,
  },
];

const target = targetLabel(env.APP_ORIGIN, ["utantill.chalmerssangkor.se"], "staging-utantill.chalmerssangkor.se");
process.exitCode = await maintenance("Utantill", target, commands);
