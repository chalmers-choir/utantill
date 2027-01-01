# Deployment

CSK runs Utantill from [csk-infra](https://github.com/chalmers-choir/csk-infra/tree/main/base/utantill). Read its [deployment policy](https://github.com/chalmers-choir/csk-infra/blob/main/docs/deployment-policy.md) for rollouts and its [shared dev guide](https://github.com/chalmers-choir/csk-infra/blob/main/docs/dev.md) for trying a pull request with `/deploy`. This page covers what is specific to Utantill.

## The image

`deploy/Dockerfile` builds one image with these commands:

- `bun run db:migrate` applies migrations, adds an example song to an empty library and exits. It needs a role that can change the schema.
- `bun run db:seed:demo` does the same. Shared dev uses that name for every app's demo data.
- `bun server.mjs` (the default) serves the web app and API on port 4174. Its role only needs to read and write rows. Start it after the migration succeeds.

The server compresses its responses. Browsers keep the files in `/assets` for good, because their names change with their content, and check every other page file again on each visit.

`GET /api/health` returns the version and environment, and 503 when the database doesn't answer. The `app.started` log entry lists which features are configured.

CSK Ops polls the database, public address, storage and Hub sign-in checks and can obtain
read-only source archive diagnostics directly. Feature checks run on demand, not on an
application timer; they never affect `/api/health`. Successful observations can be reused for
15 seconds. The response carries their original `checkedAt` and the result's `reuseMs` (zero
for uncached observations).
Register an API resource for the exact deployed Utantill origin and grant the Ops service client
`api:utantill.diagnostics.read` on that resource in the matching Hub environment for read-only access. The endpoints
verify scoped machine bearer tokens; member and editor sessions cannot use them. The receiver derives
its Hub issuer from the deployment tier and requires neither login nor service credentials.
Archive diagnostics distinguish managed database rows from bounded bucket totals; a partial listing reports observed subtotals, not a complete inventory.
Read-only diagnostics do not delete anything or return archive names or contents.

`GET /api/ops/maintenance` lists available commands using the read-only scope.
`POST /api/ops/maintenance/storage-cleanup` explicitly runs bounded managed source archive
cleanup with a separate `api:utantill.maintenance.storage-cleanup.run` machine scope, granted
only to the authorized Ops service client in the matching environment. It accepts a
version-bound UUID request and the operator ID asserted by Ops. Audit events record the
authenticated service and asserted operator separately; the latter is not a delegated Hub
user. The response contains deleted and failed counts, or an unknown outcome. Do not
automatically retry unknown outcomes. Recent request deduplication is process-local, not
across restarts. No arbitrary CLI, unmanaged object deletion or other remote write is exposed.

Logs are one JSON object per line in the [format all CSK apps share](https://github.com/chalmers-choir/.github/blob/main/docs/application-contract.md). Each API request is logged as `request.completed`, and its `requestId` is also in the response's `X-Request-ID`. Sign-ins, and changes to songs, setlists and recordings, are logged by ID. A failed Hub sign-in is `auth.sign_in_failed` with a `reason`.

## Configuration

The names follow the [application contract](https://github.com/chalmers-choir/.github/blob/main/docs/application-contract.md#configuration).

| Variable                                                                            | Value                                                                                                                                  |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                      | PostgreSQL 17                                                                                                                          |
| `ENVIRONMENT`                                                                       | `staging`, `production` and so on. Required for deployed storage; prerelease notes and the STG or DEV badge stay hidden in production. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | The private Utantill Garage bucket; all five required. Use the environment-specific CSK binding.                                       |
| `APP_ORIGIN`                                                                        | Public origin, for example `https://utantill.chalmerssangkor.se`                                                                       |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`                                              | From the Hub client                                                                                                                    |
| `API_CLIENT_ID`, `API_CLIENT_SECRET`                                                | Optional separate Hub Service Client; no outbound API feature is enabled yet.                                                          |
| `COOKIE_SECRET`                                                                     | Separate random secret of at least 32 characters (generate with `openssl rand -hex 32`); not the OIDC client secret.                   |

Unexpected browser exceptions can emit `browser.error` in the same server log stream, even for guests or before sign-in. The shared reporter accepts bounded reports only from the configured origin. It sends an error category and, if available, a numeric built-asset fingerprint and line/column; no cookies, message, stack, page address, personal or form data. Expected API refusals and connection failures are not reported.

The server validates the deployment tier, matching HTTPS origin, image version and optional listening port before connecting to PostgreSQL. Authentication, archive storage and normal logs use the same validated runtime settings; storage maintenance commands validate runtime settings only when accessing the bucket. The image always sets `NODE_ENV=production`, including shared DEV. Configure a distinct `COOKIE_SECRET` in every environment. Shared auth and API configuration derive the matching Hub issuer from the validated deployment tier. A matching legacy issuer setting remains accepted until the infrastructure cleanup; local Hub fixtures specify `HUB_ISSUER` explicitly. Leaving the Login Client pair and cookie secret empty runs the app with guest playback only. Incomplete or invalid supplied settings are rejected at startup.

Configure a distinct Service Client pair for each environment through [csk-infra](https://github.com/chalmers-choir/csk-infra/blob/main/docs/credentials.md). It is optional, has no grants by default and is kept on the server; no outbound calls are made until a feature explicitly needs them. This is independent of the Login Client and the Ops receiver.

## Sign-in and permissions

Register a Hub Login Client with the scopes `openid` and `profile`, client secret basic authentication, and the callback `<APP_ORIGIN>/api/auth/callback`.

| Who                   | Can                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------- |
| Guest                 | Play public songs                                                                            |
| Singer (any Hub user) | Also open members' songs, download source archives, comment, record, and see their own takes |
| Editor                | Also import, edit and delete songs, change visibility and arrange setlists                   |

Editors have the exact role `utantill-admin` in the UserInfo claim `https://chalmerssangkor.se/claims/utantill-roles`. Roles are read at sign-in, so sign out and in again after a change. Sessions last 12 absolute hours. The HttpOnly cookie carries a signed opaque token. The shared auth package manages the PostgreSQL session tables. They store the token digest, singer identity hash, display name, role, session timestamps and verified Hub issuer, subject and session ID (when supplied). Signing out revokes the database session immediately, including copies of that cookie. A Hub login transaction can be consumed only once. Expired sessions are rejected independently of cleanup. Expired auth records are removed in a best-effort startup pass or with the manual maintenance command below. OIDC back-channel logout is not enabled; Hub role changes still take effect at the next sign-in. The change to the shared session schema requires everyone to sign in again once; existing library and take ownership stays unchanged. Changing `COOKIE_SECRET` invalidates existing cookies independently of the OIDC client secret. If UserInfo cannot be verified, a valid ID token still establishes a singer, without editing rights.

New songs are visible to members until an editor chooses otherwise. Check that the choir may share a work before making it public.

## Stored data

| Data                                     | Where                  | Who can read it                                         | Removed when                                                                    |
| ---------------------------------------- | ---------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Voice audio                              | The singer's browser   | The singer, in that browser                             | They remove it or clear browser data                                            |
| Takes: pitch trace, timing and sung line | PostgreSQL             | The singer                                              | Never                                                                           |
| Songs, comments and setlists             | PostgreSQL             | By song visibility. Setlists and comments need sign-in. | An editor deletes the song or setlist. Authors and editors can delete comments. |
| Source archives                          | Garage, `files/<uuid>` | Signed-in users who can see the song                    | Never                                                                           |

- Takes belong to a hash of the singer's Hub identity. The API refuses requests for anyone else's, editors included. Takes of a song the singer can no longer see are hidden, and takes of a deleted song remain.
- A take waits in the browser until the server confirms it. Resending one never creates a duplicate.
- Identical uploads share one archive, so deleting a song keeps its archive. Shared storage verifies the upload before attaching it to the source and song in PostgreSQL. Abandoned uploads become eligible for cleanup after one day. A best-effort cleanup runs once at startup (up to 1,000 due files); run the maintenance command below to reclaim files that become eligible later. Retained source archives do not expire.

Retention periods, account deletion and deleting takes on the server are undecided ([#42](https://github.com/chalmers-choir/utantill/issues/42)). Don't delete rows or objects by hand until they are.

Back up PostgreSQL and the bucket together. csk-infra owns [database](https://github.com/chalmers-choir/csk-infra/blob/main/docs/postgres.md) and [storage](https://github.com/chalmers-choir/csk-infra/blob/main/docs/storage.md) backups.

## Maintenance

In Portainer, open a console in `app` and run `bun cli.ts` for the maintenance menu, or `bun cli.ts --simple` if it redraws badly. Check the target in the banner first.

| Command                            | Action                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| `bun cli.ts health`                | Whether the API answers                                                                |
| `bun cli.ts db check`              | Whether tables are readable. It doesn't prove every migration ran.                     |
| `bun cli.ts db migration-help`     | How to run migrations                                                                  |
| `bun cli.ts storage check`         | Space used by archives and takes, and archives missing from the bucket or the database |
| `bun cli.ts storage cleanup --yes` | Delete expired managed files (requires confirmation)                                   |
| `bun cli.ts auth cleanup --yes`    | Delete expired sessions, login and logout records (requires confirmation)              |

Checks exit with 1 on failure. `storage check` compares the managed `files/` prefix and the registry, and fails if a source archive is missing from the bucket. Restore that object from a paired backup.

## Running it yourself

`compose.yaml` runs Utantill with its own PostgreSQL. Copy `.env.example` to `.env`, set `POSTGRES_PASSWORD` with `openssl rand -hex 32` (hex keeps the connection URL valid) and fill in all five Garage settings. The deployed image uses the environment-specific HTTPS Garage endpoint and the `utantill` bucket. For standalone local development, use `bun run dev` instead. Then run

```sh
docker compose up --build -d --wait
```

The app listens on 127.0.0.1:4174, or `APP_PORT`. Browsers allow microphones only over HTTPS or on localhost, so put an HTTPS proxy in front. `docker compose down -v` deletes the database.
