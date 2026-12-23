import { type Command, maintenance, targetLabel } from "@chalmers-choir/maintenance";
import { SQL } from "bun";

async function health() {
  const port = Number(process.env.API_PORT ?? 4174);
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
    await db`select 1 from public.sources, public.songs limit 0`;
    console.log(
      "public.sources and public.songs are readable. Migration history was not checked.",
    );
  } finally {
    await db.close();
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
];

const target = targetLabel(
  process.env.UTANTILL_ORIGIN,
  ["utantill.chalmerssangkor.se"],
  "staging-utantill.chalmerssangkor.se",
);
process.exitCode = await maintenance("Utantill", target, commands);
