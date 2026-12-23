# Development

Start with the [quick start](../README.md#getting-started).

## Local services

`bun run dev` starts PostgreSQL 17 on 127.0.0.1:55432 and Garage (S3) on 127.0.0.1:59000, applies migrations and runs the API on port 4174 and Vite on 5173. Vite forwards `/api`. Local runs use the fixed settings in `apps/api/src/db/local.ts` and ignore deployment credentials in `.env`.

- Stop the app with Ctrl+C and the services with `bun run db:down`. Their data stays in Docker volumes.
- To serve the production build, run `bun run build` and `bun run start`, then open http://127.0.0.1:4174.
- After editing `apps/api/src/db/schema.ts`, run `bun run db:generate` and commit the migration.
- If migrations fail on an old local database, remove its volume with `bun run db:down` and `docker volume rm utantill-dev_postgres`. This deletes local songs and takes.

## Accounts

**Dev login** offers Local Alice, an editor, and Local Bob, a singer. Both can record. Sign out to act as a guest. These accounts exist only in the loopback server that `dev` and `start` run, and a server restart signs everyone out.

## Tests

| Command | Covers | Needs |
| --- | --- | --- |
| `bun run test:music` | `tests/music`: score model, notation, import, editing and the core's boundaries | Nothing |
| `bun run test:app` | `tests/app`: practice engine, scoring, sign-in, storage and release notes | Nothing |
| `bun run test:cli` | `tests/cli`: score corrections and the maintenance menu | Nothing |
| `bun run test` | All of the above | Nothing |
| `bun run test:integration` | `apps/api/test`: HTTP, permissions and persistence in a disposable database | Docker, or `UTANTILL_TEST_DATABASE_URL` |
| `bun run corpus` | The importer against real choir scores | The corpus |

Put a test where its subject belongs, not where its imports live. A rule about how music is read goes in `tests/music`. CI runs everything except the corpus, and also type-checks, builds and audits dependencies.

### Corpus

The choir's scores can't be committed, so run this by hand after changing the importer or `unroll`. Point `UTANTILL_CORPUS` at a folder of MusicXML files (default `~/Downloads/MusicXML`). The script rewrites `tests/corpus-summary.txt`, one line per score. Review its diff and commit it with your change. Full results go to `.corpus/new`, and are compared with the first importer's results in `.corpus/legacy` if you have them. `--only TEXT` checks matching files without touching the summary. `scripts/convert-mscz.sh` converts MuseScore files.

## Release notes

Singers read curated notes in the library and at `/changelog`. To announce an update, copy [v0.0.6](../releases/v0.0.6.json) to `releases/vX.Y.Z.json` and update the version, date, and English and Swedish text. The build includes notes up to `VERSION`. Restart Vite after changing them.

Optional guidance for editors goes in `releases/editors/vX.Y.Z.json` in the same format. Only editors see it in the library, but it ships in the public bundle, so keep secrets out.
