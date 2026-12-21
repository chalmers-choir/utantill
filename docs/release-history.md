# Utantill changelog

## Unreleased

- After [shared dev setup](https://github.com/chalmers-choir/csk-infra/blob/main/docs/dev.md),
  maintainers with write access can deploy a trusted PR from this repository by posting
  a new `/deploy` comment or running **Deploy PR to shared dev** on main.

- Operators can run `bun cli.ts` in the application container for read-only health and database checks.

### Deployment

- **Configuration:** Move existing local archives to S3 before upgrading. S3 is required. Incomplete Hub settings disable sign-in and the startup log lists missing settings.

- **Configuration:** `UTANTILL_BOOTSTRAP_EDITOR_EMAIL` is removed. Editing now requires the `utantill-admin` role from Hub, and sign-in no longer asks for the `email` scope. Remove the variable from each deployment. The `email` scope can be removed from Utantill's Hub client.

## v0.0.6 — 2026-12-19

The health check reports the version, like every CSK app. Nothing changes for singers or editors.

### Deployment

- **Configuration:** Move existing local archives to S3 before upgrading. S3 is required. Incomplete Hub settings disable sign-in and the startup log lists missing settings.

- **`/api/health` reports the version, and 503 when the database doesn't answer.** It answers
  `{"status":"ok","version":…}` (was `{"ok":true}`), the same shape as every CSK app. The stack's
  healthcheck only looks at the status code.

## v0.0.5 — 2026-12-19

Nothing changes for singers or editors.

### Before upgrading

- **Breaking: archived sources move to S3-compatible storage.** Set `S3_ENDPOINT`, `S3_REGION`,
  `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` (Utantill's bucket on the CSK storage
  service), then copy the existing `sources/<sha256>.zip` files from the blobs volume into the
  bucket under the same keys. Without any `S3_*` settings, sources still go to `UTANTILL_BLOB_DIR`;
  some but not all of them stop the API.
- **Breaking: the image runs on Bun.** Run migrations with `bun run db:migrate` instead of
  `npm run db:migrate`. The container runs as the `bun` user.
- **Vercel is no longer supported.** `vercel.json`, the Vercel function, Vercel Blob and
  `BLOB_READ_WRITE_TOKEN` are gone. The CLI's `prod` environment is now
  `https://utantill.chalmerssangkor.se`.

## v0.0.4 — 2026-12-19

The first release from the `chalmers-choir` organization. Nothing changes for singers or editors.

### Before upgrading

- **The image moves.** The repository now lives in the `chalmers-choir` organization, so releases
  publish `ghcr.io/chalmers-choir/utantill`. Earlier versions stay under
  `ghcr.io/liamcco`.

## v0.0.3 — 2026-12-18

Migrations now run as their own step before the app starts. Nothing changes for singers or editors.

### Before upgrading

- **Separate migration step.** The image no longer applies database migrations when it starts. Run
  `npm run db:migrate` in the same image as a one-shot job before each release starts, as the
  Compose file's `migrate` service does. The app can then connect as a role that reads and writes
  rows but cannot change the schema. Production needs the new migrate job in csk-infra before this
  release is deployed.

## v0.0.2 — 2026-12-18

The first release published as a container image, for running Utantill on CSK's own server.
Nothing changes for singers or editors.

### Before upgrading

- **New image.** Each release is published as `ghcr.io/<owner>/utantill`, tagged with its version.
  The app applies database migrations when it starts.

## v0.0.1 — 2026-12-18

Choose a song, pick your part and practise it from the first read-through to a concert run. This first beta brings the score, choir playback and pitch review into one rehearsal workflow.

### Find and hear your part

- Search the library by song or composer. Guests can play public songs, change tempo, mix voices and loop measures.
- Share a practice link to a specific voice and passage. Read engraved sheet music page by page with one voice highlighted.
- Follow the written music through repeats, alternate endings, jumps and different verses.

### Nine ways to rehearse

- **Open score** follows the music as you sing. **Phrase by phrase** repeats a line with adjustable boundaries. **Slow build** works a difficult passage back up to tempo.
- **Follow my voice** waits for each pitch. **Tap the rhythm** checks note onsets against the beat.
- **Missing bars** hides measures. **Finish the line** turns lyrics into recall cards.
- **Concert** follows the words without notation. **Concert test** mutes the guide after the count-in and reports pitch accuracy and detection coverage.

### Signed-in singers

- Open shared rehearsal and concert setlists with notes for each piece. Comment on a song, measure, voice or note and revisit unresolved passages.
- Check microphone levels and delay, use live pitch feedback without recording or record a take for private review. Compare pitch with the target and listen back with the mix.
- Download available source archives. Personal scores and takes stay scoped to their singer.

### Editors

- Start with a blank SATB or TTBB score, or import MusicXML, MXL or a ZIP. Review interpretation decisions for divisi, lyrics, accompaniment, repeats and octaves. Check optional MIDI, audio and PDF sources.
- Edit written measures, voices, notes, rests, key, meter, tempo and syllables. Audition changes, use undo and redo, and detect stale revisions when saving.
- Arrange setlists and choose public, member or editor visibility. The library now includes a dismissible release summary with editor guidance for editors.

### Beta setup

Guest playback works without CSK Hub. Sign-in unlocks singer features and the editor role controls shared content. Use headphones for pitch work. The current schema replaces earlier development migrations. Preserve existing data before changing databases and review the [setup and import guide](https://github.com/liamcco/utantill/blob/v0.0.1/README.md).
