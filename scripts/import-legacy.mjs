// Run from import-legacy.sh in a temporary directory containing a copy of .data.
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";

const source = new PGlite("./data");
const target = postgres("postgres://utantill:development@127.0.0.1:55432/utantill");
try {
  await target.begin(async (sql) => {
    await sql`LOCK TABLE songs, practice_sessions IN EXCLUSIVE MODE`;
    const [existing] = await sql`
      SELECT EXISTS (SELECT FROM songs WHERE id <> 'ode-to-joy' OR revision <> 1)
          OR EXISTS (SELECT FROM practice_sessions) AS populated`;
    if (existing.populated) throw Error("Import requires a fresh development database.");
    for (const table of ["songs", "practice_sessions"]) {
      let offset = 0;
      while (true) {
        const { rows } = await source.query(
          `SELECT row_to_json(t)::text AS data FROM ${table} t ORDER BY id LIMIT 1 OFFSET $1`,
          [offset],
        );
        if (!rows.length) break;
        if (table === "songs") {
          await sql`INSERT INTO songs SELECT * FROM json_populate_record(NULL::songs, ${rows[0].data}::text::json)
            ON CONFLICT (id) DO UPDATE SET score=excluded.score, revision=excluded.revision, archive=excluded.archive`;
        } else {
          await sql`INSERT INTO practice_sessions SELECT * FROM json_populate_record(NULL::practice_sessions, ${rows[0].data}::text::json)`;
        }
        offset++;
      }
      console.log(`Read ${offset} rows from ${table}`);
    }
    await sql`SELECT setval(pg_get_serial_sequence('practice_sessions','id'),
      coalesce(max(id),0)+1, false) FROM practice_sessions`;
  });
} finally {
  await target.end();
  await source.close();
}
