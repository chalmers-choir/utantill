# Utantill

## Development

Install Bun 1.4.5 and Docker with Compose. From the repository root run

```sh
bun install --frozen-lockfile
bun run dev
```

Open http://127.0.0.1:5173. Vite forwards /api to Hono on port 4174. Development starts Garage on 127.0.0.1:59000 (see `apps/api/src/db/local.ts` for local S3 settings) and PostgreSQL 17 on 127.0.0.1:55432 with its own persistent volume. It ignores deployment database credentials. Stop the app with Ctrl+C and stop PostgreSQL with `bun run db:down`. To serve the production build locally, run `bun run build` followed by `bun run start` and open http://127.0.0.1:4174.

Use **Dev login** to choose Local Alice or Local Bob. Alice simulates an editor. Bob has ordinary singer access. Both can record and score. Sign out to switch accounts or check guest playback. Only the loopback entry point used by `bun run dev` and `bun run start` enables these fake accounts. It uses the fixed development database and a fresh session key on each server start.

- `bun test` runs the timing, pitch, scoring and import tests.
- `bun run test:integration` starts local PostgreSQL and tests the API in a disposable schema.
- `bun run build` type-checks all workspaces and tests, then builds both apps.

### Repository layout

- `packages/core/src/score` holds the score model. A `Score` is stored as written: measures with printed labels, time and key changes, repeats, voltas, segno, coda, fine and D.C./D.S. jumps; parts with stable ids, each with a main voice and optional divisi voices; notes with integer tick positions (10080 per quarter note), spelled pitches and syllables per verse. `unroll(score, meta)` computes the played `Performance` that playback, practice and scoring read. `validate.ts` checks a score, `edit.ts` holds the editor's pure operations, `mei.ts` writes MEI for the sheet view and `legacy.ts` converts the old expanded format.
- `packages/core` also contains tuning, pitch filtering, take analysis, the text dump and changesets (`notation.ts`, `changeset.ts`) and the API contract (`api.ts`). It has no dependency on either app.
- `apps/api/src/features/library/import` is the staged importer: `parse.ts` reads MusicXML faithfully, `interpret.ts` applies named rules that each record a decision an editor can override, and `checks.ts` compares optional MIDI, audio and PDF files with the unrolled score.
- `apps/api/src/db/schema.ts` is the single Drizzle schema. Migrations live in `apps/api/drizzle`. `apps/api/src/blob` stores archived sources in a private S3 bucket.
- `apps/web/src/features` has practice, library (editor and import), scoring, comments, setlists, sheet (Verovio) and help screens. `apps/cli` prints and corrects scores.
- `tests` covers behavior across workspaces. PostgreSQL integration checks live in `apps/api/test`.

### Local database

`bun run dev` applies migrations on startup. The schema was squashed into one initial migration on 2026-12-18, so a local database created earlier must be emptied first (drop the `public` schema, or remove the dev volume with `bun run db:down` and `docker volume rm utantill-dev_postgres`). Load the reviewed corpus with the batch import below.

## Deployment

### CSK Hub sign-in

Guests can browse and play songs, choose parts, mix voices and loop measures. Signed-in users can download source archives and use the microphone. Only editors can import or edit shared songs. Each singer can only access their own scores and takes.

Register a Hub Login Client with the `openid` scope, client secret basic authentication and callback `https://utantill.chalmerssangkor.se/api/auth/callback`. Editing is granted by the exact role `utantill-admin` in the UserInfo array `https://chalmerssangkor.se/claims/utantill-roles`. Permissions are checked at sign-in. Sign out and back in to refresh permissions. Set these server-side variables together for each deployment.

- `UTANTILL_ORIGIN` is the public app origin, e.g. `https://utantill.chalmerssangkor.se`. Register the matching origin plus `/api/auth/callback` in Hub.
- `UTANTILL_HUB_ISSUER` is `https://portal.chalmerssangkor.se/api/auth`.
- `UTANTILL_HUB_CLIENT_ID` and `UTANTILL_HUB_CLIENT_SECRET` come from Hub.

Without Hub configuration, deployed apps allow guest playback only. Upgrading from the hardcoded email exception invalidates existing session cookies. Sessions last 12 hours. Signing out clears the Utantill session. Rotating the client secret invalidates existing sessions.

### Docker Compose

Copy `.env.example` to `.env`. Use `openssl rand -hex 32` for POSTGRES_PASSWORD. Use hex so the password works in the connection URL. Run `docker compose up --build -d --wait`. The app listens on 127.0.0.1:4174 by default. Set APP_PORT to change the host port. Put an HTTPS proxy in front for remote microphone access. The `migrate` service applies pending migrations and exits before the app starts. Configure the S3 bucket in `.env` before starting. Copy any existing archives from the old blobs volume to the bucket with their object paths intact before upgrading. Back up PostgreSQL and the bucket. Avoid `docker compose down -v` when keeping data.

### Releases

Change only `VERSION` to declare a release. Review the PR preview before merging.
Ordinary PRs need no release edits. See [releasing](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md)
and [deployment policy](https://github.com/chalmers-choir/csk-infra/blob/main/docs/deployment-policy.md).

To announce an update, copy [v0.0.6](releases/v0.0.6.json) to `releases/vX.Y.Z.json`
and update the version, date, English and Swedish text. The web build lists entries
up to `VERSION` at `/changelog` and uses the newest one in the library. Restart
Vite after changing notes locally. Put optional editor guidance in
`releases/editors/vX.Y.Z.json` using the same format. Only editors see it in
the library, but all notes ship in the public bundle.

## Portainer maintenance

Open a console in `app` in its default working directory. Run `bun cli.ts` for the interactive menu or `bun cli.ts --simple` for numbered choices. Choose Back or Exit to leave. Verify the target against the stack, since the banner uses `UTANTILL_ORIGIN`.

Use `bun cli.ts health` or `bun cli.ts db check` for individual checks (exit 1 on failure). Table access does not prove all migrations ran. See `bun cli.ts db migration-help` for the separate migration job.

[Archived technical history](docs/release-history.md)
