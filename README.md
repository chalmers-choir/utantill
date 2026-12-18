# Utantill

## Development

Install Bun 1.4.5 and Docker with Compose. From the repository root run

```sh
bun install --frozen-lockfile
bun run dev
```

Open http://127.0.0.1:5173. Vite forwards /api to Hono on port 4174. Development starts PostgreSQL 17 on 127.0.0.1:55432 with its own persistent volume. It ignores deployment database credentials. Stop the app with Ctrl+C and stop PostgreSQL with `bun run db:down`. To serve the production build locally, run `bun run build` followed by `bun run start` and open http://127.0.0.1:4174.

Use **Dev login** to choose Local Alice or Local Bob. Alice simulates an editor. Bob has ordinary singer access. Both can record and score. Sign out to switch accounts or check guest playback. Only the loopback entry point used by `bun run dev` and `bun run start` enables these fake accounts. It uses the fixed development database and a fresh session key on each server start.

- `bun test` runs the timing, pitch, scoring and import tests.
- `bun run test:integration` starts local PostgreSQL and tests the API in a disposable schema.
- `bun run build` type-checks all workspaces and tests, then builds both apps.

### Repository layout

- `packages/core/src/score` holds the score model. A `Score` is stored as written: measures with printed labels, time and key changes, repeats, voltas, segno, coda, fine and D.C./D.S. jumps; parts with stable ids, each with a main voice and optional divisi voices; notes with integer tick positions (10080 per quarter note), spelled pitches and syllables per verse. `unroll(score, meta)` computes the played `Performance` that playback, practice and scoring read. `validate.ts` checks a score, `edit.ts` holds the editor's pure operations, `mei.ts` writes MEI for the sheet view and `legacy.ts` converts the old expanded format.
- `packages/core` also contains tuning, pitch filtering, take analysis, the text dump and changesets (`notation.ts`, `changeset.ts`) and the API contract (`api.ts`). It has no dependency on either app.
- `apps/api/src/features/library/import` is the staged importer: `parse.ts` reads MusicXML faithfully, `interpret.ts` applies named rules that each record a decision an editor can override, and `checks.ts` compares optional MIDI, audio and PDF files with the unrolled score.
- `apps/api/src/db/schema.ts` is the single Drizzle schema. Migrations live in `apps/api/drizzle`. `apps/api/src/blob` stores archived sources in Vercel Blob or on the filesystem behind one interface.
- `apps/web/src/features` has practice, library (editor and import), scoring, comments, setlists, sheet (Verovio) and help screens. `apps/cli` prints and corrects scores.
- `tests` covers behavior across workspaces. PostgreSQL integration checks live in `apps/api/test`.

### Local database

`bun run dev` applies migrations on startup. The schema was squashed into one initial migration on 2026-12-18, so a local database created earlier must be emptied first (drop the `public` schema, or remove the dev volume with `bun run db:down` and `docker volume rm utantill-dev_postgres`). Load the reviewed corpus with the batch import below.

## Deployment

### CSK Hub sign-in

Guests can browse and play songs, choose parts, mix voices and loop measures. Signed-in users can download source archives and use the microphone. Only editors can import or edit shared songs. Each singer can only access their own scores and takes.

Register a Hub Login Client with the `openid` scope, client secret basic authentication and callback `https://utantill.vercel.app/api/auth/callback`. Editing is granted by the exact role `utantill-admin` in the UserInfo array `https://chalmerssangkor.se/claims/utantill-roles`. If Hub does not yet send that claim, set `UTANTILL_BOOTSTRAP_EDITOR_EMAIL` to one verified editor address and enable the `email` scope before upgrading. No address has access by default. Any supplied role claim takes precedence, including an empty array. Remove the fallback once roles are available. Permissions are checked at sign-in. Sign out and back in to refresh permissions. Set these server-side variables together for each deployment.

- `UTANTILL_ORIGIN` is the public app origin, e.g. `https://utantill.vercel.app`. Register the matching origin plus `/api/auth/callback` in Hub.
- `UTANTILL_HUB_ISSUER` is `https://csk-hub.vercel.app/api/auth`.
- `UTANTILL_HUB_CLIENT_ID` and `UTANTILL_HUB_CLIENT_SECRET` come from Hub.

Without Hub configuration, deployed apps allow guest playback only. Upgrading from the hardcoded email exception invalidates existing session cookies. Sessions last 12 hours. Signing out clears the Utantill session. Rotating the client secret invalidates existing sessions.

### Docker Compose

Copy `.env.example` to `.env`. Use `openssl rand -hex 32` for POSTGRES_PASSWORD. Use hex so the password works in the connection URL. Run `docker compose up --build -d --wait`. The app listens on 127.0.0.1:4174 by default. Set APP_PORT to change the host port. Put an HTTPS proxy in front for remote microphone access. The `migrate` service applies pending migrations and exits before the app starts. Back up the postgres volume and avoid `docker compose down -v` when keeping data.

### Releases

Move the Unreleased entries in [CHANGELOG.md](CHANGELOG.md) into a section headed `## vX.Y.Z — YYYY-MM-DD`, merge, then tag that commit with `git tag -a vX.Y.Z -m "Utantill vX.Y.Z"` and push the tag. The [release workflow](.github/workflows/release.yml) runs the checks, publishes `ghcr.io/<owner>/utantill` tagged with the version and `sha-<commit>`, and drafts a GitHub pre-release with the changelog section and image digest. Review and publish the draft. Production changes only when `csk-infra` pins the new digest.

### Vercel

Import the repository root as a single project. The root vercel.json builds both apps with Bun, serves Vite assets and routes API requests to the Node function in api/index.mjs. Set DATABASE_URL to a pooled PostgreSQL connection and configure CSK Hub as above. Use separate databases and clients for preview and production. Connect a private Vercel Blob store to the project so `BLOB_READ_WRITE_TOKEN` is set; archived sources are stored there. Before the first deployment and on schema changes, run `bun run db:migrate` with DATABASE_URL set to the target database (use the unpooled URL). It applies the Drizzle migrations and seeds the example in an empty library. The function does not run migrations. To move off Vercel, set `UTANTILL_BLOB_DIR` instead of the token and copy the blobs across; the keys are `sources/<sha256>.zip`.

Check /api/health and /api/songs after deploying. [Vercel function limits](https://vercel.com/docs/functions/limitations) apply to uploads and downloads. The default 4.5 MB request limit includes multipart overhead. Use Compose for larger archives.

## Rehearsal

Open **Library**, choose a song and select your voice part. The preview traces the first twenty notes of your part. Choose **Change mode** beside the song title to switch activities. Links to a specific song, part and measure still open the score directly.

- **Phrase by phrase** loops a line. **Adjust phrase** moves the first and last notes for the current exercise. The app joins hyphenated syllables, uses rests and punctuation as phrase boundaries and splits long lines at words or bars. The same rules apply to Swedish lyrics. The app uses the score’s lyric markings and doesn’t infer grammar.
- **Slow build** starts at about 65% of the written tempo. Adjust speed by hand or enable pitch feedback. With automatic increases on, a pass with at least 80% pitch accuracy and pitch detected on at least 80% of notes raises the speed by about five percentage points.
- **Follow my voice** waits for a pitch within 40 cents of the written note for about 140 ms. Move the vertical bar into the green band. Separate repeated notes with a short break. **Hear note** plays a reference pitch.
- **Tap the rhythm** plays the metronome. Tap the pad or press Space within 140 ms of each note onset. Each onset counts once.
- **Missing bars** hides odd or even measures. Choose **Reveal** to check your memory. **Finish the line** uses flashcards with a written prompt, a reveal and optional playback. Mark the line recalled or queue it again.
- **Concert** follows the words of the selected part. **Concert test** plays a full pass with your guide muted after the count-in. It reports pitch accuracy and how many notes had detected pitch. The result can link directly to a measure to practise. The test does not assess pronunciation or save audio or a score.

For **Open score**, put on headphones and press Play. Enable **Microphone for live pitch** in Practice settings for feedback without recording. To share a song, select a voice and copy the practice URL. The link opens the same song and voice, including numbered TTBB parts. The count-in uses the starting time signature, including at a loop start. A pickup completes the count-in measure. A quarter-note pickup in 4/4 starts after three clicks, and an eighth-note pickup starts after three and a half beats. For example, 3/4 gives three quarter-note clicks and 6/8 gives six eighth-note clicks. Your starting pitch sounds on the first click even if your part is muted in the mixer. Use the mixer to learn your part in isolation and then practise with the remaining voices. Click a note or use the timeline to seek. Scroll the mouse wheel, swipe horizontally or drag the score and review roll to move the playback scrubber. Restart clears the score. Choose **Practice settings → Microphone input** to select an input for practice, recording and delay tests. Use **Show microphones** to grant access if the list is empty. The browser remembers the choice per singer. Stop recording before switching, then check the timing compensation for your new input. Microphone access requires localhost or HTTPS and a host browser that grants capture permission.

The demo uses a custom SATB setting of Beethoven’s Ode to Joy with the first verse of Henry van Dyke’s Joyful, Joyful, We Adore Thee. The score, synthesizer, and pitch detector share one timeline.

## Library and import

Choose **Library → Add song**. Start a blank SATB or TTBB score, or open partwise MusicXML (.musicxml, .xml or .mxl) directly or inside a ZIP with optional MIDI, audio and PDF files. **Library → Preparing scores for import** (`/help/import`) explains how to prepare files in MuseScore or Sibelius so they import cleanly. `bun run cli lint song.mxl` runs the same checks locally, and `scripts/convert-mscz.sh` converts a folder of MuseScore files with the MuseScore command line.

The preview lists every decision the importer made, warnings first: which lyric lines are verses, which split lines are divisi chords or divisi voices, which parts are accompaniment, the TTBB layout, tenor octaves and repeat jumps. Change a decision and the preview is rebuilt. Choose **Edit draft** to correct the score before saving or **Add to library** to save it. Drafts are kept in IndexedDB per editor until you save; see **Library → Drafts on this device**.

The importer reads repeats with play counts, volta endings, segno, coda, To coda, Fine, D.C. and D.S. After a jump, repeats are not taken again and a volta group plays its last ending, or the one holding the Fine or To coda. Verse n is sung the nth time a measure is heard. Stacked verses printed without repeat marks play the whole song once per verse. Accompaniment is played on its own mixer channel and is never scored. Scores support 1–16 vocal lines. Import limits are 64 MB compressed, 128 MB unpacked, 12 MB of XML and 30,000 notes.

Optional MIDI files are compared with the unrolled score. At least 95% of notes must agree in pitch, start (within 0.08 quarter notes) and duration (within 25% or 0.1 quarter notes). Explicit tempo events must agree within 1 BPM. Audio duration is compared with score length with a tolerance of 2% or one second. PDF metadata provides a title check. Remove or fix mismatches before import. Sources are archived unchanged and signed-in singers can download them.

Each song has a visibility: public (guests), members (signed in) or editors. Editors change it in the library.

### Editing

The editor shows each written measure once, with repeat barlines, voltas, jump marks and printed bar numbers. Select a note or rest in any visible voice. Left and right move through the line. A–G sets a pitch in the key near the current register. On a rest, choose a duration and type pitches to enter notes. Up and down shift by semitones; hold Shift for octaves. **Split** divides a note, **Rest** or Backspace removes it. A note longer than the rest of its measure is tied into the next. Note offsets range from −100 to +100 cents.

Press L to edit lyrics. Choose the verse to edit; all verses are shown under the staff. Space advances, Shift+Space moves back, and a hyphen joins syllables. Paste text such as `Hal-le-lu-jah _` for five attacks. Earlier and Later shift the verse from the selected note on. Fill blanks copies syllables from another voice at equal onsets.

The measure panel sets the printed label, meter, key, repeat start and end, endings, segno, coda, To coda, Fine, D.C./D.S., and which verse each pass sings. **Voices** adds, duplicates, renames and removes lines, sets clefs and roles, and extracts a divisi chord tone into its own voice. Tempo marks and rit./accel. ramps attach to written bars. **Song details** edits title, composer, lyricist, arranger, base tempo, opening key and how many times the song is sung through.

Audition the selection or play from it. Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z redoes and Cmd/Ctrl+S saves. A save made from an older revision is refused; **Open latest in new tab** lets you reapply your changes. Older takes keep their own timing and pitch targets.

### Comments

Signed-in singers can comment on a whole song, a bar for every voice or one voice, or a single note. Open **Comments** in Open score or in the editor. Dots mark bars and notes with open comments. Authors edit their comments; authors and editors resolve or delete them. Comments refer to written measures and notes, so they appear on every pass through a repeat.

### Setlists

**Setlists** collects songs for a concert or rehearsal with a date, notes and a note per song. Editors create and arrange them; signed-in singers open them and rehearse from them.

### Sheet music

`/songs/<id>/sheet` engraves the written score with Verovio, page by page, and can highlight one voice. The engraver loads only on that page.

### Correcting scores against their source

The [Utantill CLI](apps/cli/README.md) prints a stored score as written, by printed bar with one words line per verse, and turns a changeset of corrections into a plan with a reviewable diff. An agent can compare the dump with the source PDF, write the changeset and run `bun run cli plan`. The project skill `reconcile-score` describes that loop. To apply a plan, open the song in the editor, choose **Open plan**, check the listed bars and choose **Save changes**. Plans made from an older revision are refused.

### Batch import

Set DATABASE_URL to the target PostgreSQL database and the blob settings for the target. Supply a JSON object mapping each reviewed filename to its lowercase SHA-256 hex digest. Files outside the manifest are ignored. Run without `--apply` to validate and count pending songs.

```sh
bun apps/api/src/db/import-musicxml.ts /path/to/scores /path/to/manifest.json
bun apps/api/src/db/import-musicxml.ts /path/to/scores /path/to/manifest.json --apply --visibility=public
```

The script checks every file before writing and inserts the batch in one transaction. IDs follow the source file hash, so reruns skip songs already present and preserve edits.

`bun run corpus` imports every file in `UTANTILL_CORPUS` (default `~/Downloads/MusicXML`) and rewrites `tests/corpus-summary.txt`. Review that diff whenever the importer changes. Production was reset from this corpus on 2026-12-18; 137. Ave Maria was deferred.

## Data

Hono serves an OpenAPI description at /api/openapi.json. PostgreSQL holds songs (the written score as JSONB, import decisions and a revision counter for conflict checks), source metadata, takes with binary pitch frames, comments and setlists. Source bundles live in the blob store. The server checks ownership using the verified Hub issuer and subject.

## Working on the code

Keep the staff and the selected musical position visible; a conductor should be able to fix one line, check it against the choir and continue entering lyrics without hunting through dialogs. Check phones for staff width, toolbar wrapping, the mixer and transport reach.

- Never edit a `Performance`. Edit the written `Score` and unroll it again. Keep each voice sorted and monophonic per voice; chords hold aligned divisi. Validate with `scoreProblem`.
- New importer heuristics belong in `interpret.ts` as a named decision with a stable key, and with options when an editor might disagree. Run `bun run corpus` and review `tests/corpus-summary.txt`.
- `tempo.ts` is the one clock for synthesis, seeking, recording, review and mix alignment. `engine.ts` schedules on the Web Audio clock. Takes store their own snapshot of the notes they were sung against.
- Run `bun test`, `bun run test:integration`, `bun run build` and `git diff --check`. Browser checks are manual: import a file and change a decision, edit a repeated bar and a second verse, save from two tabs, add comments, record and review a take.

## Recording and intonation

Choose **Record** in the playback controls to enable the microphone and start recording. Stop and choose **Recorded · Review** to open the song in Scoring. Finishing the piece, restarting, switching parts or completing a loop also saves the current take. Closing a tab with an unfinished take can lose it. Recording continues between loop passes. Stopping releases the microphone unless it was already enabled in settings.

**Scoring** suggests bars to loop and lists songs with synced takes or playback history in this browser. Open a song for its pitch charts and recordings. **Clear all recordings from browser** removes local audio for that song only. Scores and pending score uploads remain.

In the song’s **Recordings** section, use **All parts** to play your voices together. Record each part of the same score revision from the same starting beat at the same rehearsal speed. Pauses and written tempo ramps are supported. Takes with skips or manual speed changes are excluded. The mix picks the highest-scoring compatible take for each part in this browser. It uses an unscored take only if that part has no scored take. Ties favor the longest shared passage, then the newest take. Playback ends when the shortest selected take ends. Expand **Recordings in this mix** to see which takes are playing.

Finished takes are staged locally before uploading score data. Pending uploads retry on reconnect and startup. **Scoring → Retry sync** retries immediately. The browser skips rejected uploads (400, 413 or 422) during later loop passes until a manual retry or reload. A deployment size limit or invalid score may require a server change. The unique practice_upload index ensures that retrying after a lost response cannot duplicate a take. The browser stores mono PCM in a separate IndexedDB database per singer at this origin. Use separate browser profiles on shared devices because anyone with direct access to browser storage can inspect local audio. Changing browser profiles, hostnames or ports will not carry recordings across. Clearing browser storage can remove them. The trash button in a review removes local audio while retaining the score. The server receives signed pitch errors and timing segments, never voice audio. Earlier summary-only sessions cannot be reconstructed.

The pitch detector checks isolated octave jumps against adjacent readings on the same note. A single octave glitch that immediately returns to the previous pitch is skipped. Sustained octave changes still count. The tuner and review line lightly smooth small fluctuations for display only.

The piano roll shows orange target bars and your detected pitch on a shared chromatic scale. Use the zoom buttons to adjust the time window. Click anywhere on the roll to seek. Choose either track independently or hear both. A semitone is 100 cents. Each stable voiced sample earns max(0, 100 minus absolute error in cents). Scores average these points, ignoring silence and short transitions. Mean signed error indicates sharp or flat bias. Mean absolute error shows typical distance without cancellation. This measures intonation on detected notes, not coverage or rhythm.

## Delay test

Pause playback. Open **Practice settings → Sing on the beat** and start the test while wearing headphones. Listen to one bar of four clicks at 75 BPM. Sing four short “da” syllables on the next four clicks. Follow the sound and leave a gap after each syllable. The app checks for at least three consistent voiced attacks and suggests their median timing offset. The estimate assumes you sing on the beat, so your own timing affects it. Choose **Use** to save it for this browser. The mic samples used by the test stay in memory only during calibration.

For a separate acoustic measurement, select **Earpiece test**. Take off the headphones, hold one earpiece next to the active mic and choose Test delay. The app correlates three short sweeps with the input. It accepts results within 15 ms of one another and offers the median as a saved setting. The 0–600 ms estimate includes playback and capture latency. Retest after changing devices or audio routing. If isolation or processing suppresses the sweeps, use the manual adjustment.
