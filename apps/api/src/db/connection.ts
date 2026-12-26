import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export function connect(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is required");
  return drizzle({ client: postgres(url, { max: 3, idle_timeout: 20, prepare: false }) });
}

export type Database = ReturnType<typeof connect>;
