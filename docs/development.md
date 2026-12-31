# Development

Start with the [quick start](../README.md#getting-started).

## Local services

`bun run dev` starts PostgreSQL 17 on 127.0.0.1:55432 and Garage (S3) on 127.0.0.1:59000, applies migrations and runs the API on port 4174 and Vite on 5173. Vite forwards `/api`. Local runs use the fixed settings in `apps/api/src/db/local.ts` and ignore deployment credentials in `.env`.

- Stop the app with Ctrl+C and the services with `bun run db:down`. Their data stays in Docker volumes.
- To serve the production build, run `bun run build` and `bun run start`, then open http://127.0.0.1:4174.
- After editing `apps/api/src/db/schema.ts`, run `bun run db:generate` and commit the migration.
- If migrations fail on an old local database, remove its volume with `bun run db:down` and `docker volume rm utantill-dev_postgres`. This deletes local songs and takes.

## Browser API contract

After changing an OpenAPI route or schema, run `bun run generate:api` and commit both `contracts/openapi.json` and `apps/web/src/api/generated/`. Use generated operations via `apps/web/src/api/client.ts`. The independent generator uses the pinned TypeScript version required by Hey API. CI runs `bun run check:generated` to detect drift; never edit generated code by hand.

## Accounts

**Dev login** offers **Local Alice (editor)** and **Local Bob (singer)**. Both can record. Sign out to act as a guest. These accounts exist only in the loopback server that `dev` and `start` run, and a server restart signs everyone out.

## Tests

| Command                    | Covers                                                                          | Needs                          |
| -------------------------- | ------------------------------------------------------------------------------- | ------------------------------ |
| `bun run test:music`       | `tests/music`: score model, notation, import, editing and the core's boundaries | Nothing                        |
| `bun run test:app`         | `tests/app`: practice engine, scoring, sign-in, storage and release notes       | Nothing                        |
| `bun run test:cli`         | `tests/cli`: score corrections and the maintenance menu                         | Nothing                        |
| `bun run test:unit`        | All of the above                                                                | Nothing                        |
| `bun run test:integration` | `apps/api/test`: HTTP, permissions and persistence in a disposable database     | Docker, or `TEST_DATABASE_URL` |
| `bun run test:e2e`         | `tests/browser`: the built app in Chromium                                      | The same, and Chromium         |
| `bun run corpus`           | The importer against real choir scores                                          | The corpus                     |

Put a test where its subject belongs, not where its imports live. A rule about how music is read goes in `tests/music`. Also run `bun run format`, `bun run lint` and `bun run typecheck` before you open a pull request. The [shared CI](https://github.com/chalmers-choir/.github/blob/main/docs/continuous-integration.md) runs everything except the corpus, and also builds and audits dependencies.

### Browser tests

Install Chromium once with `bun run playwright install --only-shell chromium`. `bun run test:e2e` builds the app and serves it on a free port with a disposable database and local sign-in. Arguments go to Playwright, such as `bun run test:e2e recording`. After a failure, open the trace with `bun run playwright show-trace test-results/*/trace.zip`. CI keeps it for seven days as `browser-test-results`.

These tests cover the few flows that would hurt most if they broke. Rules and edge cases belong in the faster suites.

| File               | Flow                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `practice.e2e.ts`  | Play a song as a guest, open every rehearsal mode, and use the player on a phone                          |
| `recording.e2e.ts` | Record a take without a connection, save it later, review it, and keep it from the next singer to sign in |
| `editor.e2e.ts`    | Resume a draft after leaving the page, and refuse to overwrite a newer version                            |
| `library.e2e.ts`   | Import a score, keep it from guests, and show its sheet music                                             |

The microphone is a steady tone that `scripts/test-e2e.ts` writes, 30 cents below the soprano's A4 in the score from `fixtures.ts`. The accuracy of a take is therefore known. The tests share a library and run side by side, so give every song a unique title.

### Corpus

The choir's scores can't be committed, so run this by hand after changing the importer or `unroll`. Point `UTANTILL_CORPUS` at a folder of MusicXML files (default `~/Downloads/MusicXML`). The script rewrites `tests/corpus-summary.txt`, one line per score. Review its diff and commit it with your change. Full results go to `.corpus/new`, and are compared with the first importer's results in `.corpus/legacy` if you have them. `--only TEXT` checks matching files without touching the summary. `scripts/convert-mscz.sh` converts MuseScore files.

## Releases

Ordinary pull requests need no release edits. To release, follow [CSK's release guide](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md): change `VERSION`, and add the announcement in the same pull request. The Release check validates both and previews them.

### Release notes

Singers read curated notes in the library and at `/changelog`. Write them in `releases/vX.Y.Z.json` in English and Swedish ([format](https://github.com/chalmers-choir/csk-shared/tree/main/packages/release-notes)). If singers won't notice the release, a reviewer can exempt it with the label `skip-whats-new`.

The library announces only the running version. Prereleases show outside production only, where `ENVIRONMENT` says so. Restart Vite after changing the notes.

Optional guidance for editors goes in `releases-editors/vX.Y.Z.json` in the same format, beside an announcement for the same version. Only editors see it, but it ships in the public bundle, so keep secrets out. It has its own directory because the Release check allows only announcements in `releases/`; `bun run test:app` checks it instead.
