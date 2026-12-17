# Utantill

For work on notation, playback or recording, see the [score editor and practice handoff](HANDOFF.md).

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

- `apps/web/src/app` owns the React shell. The router in `main.tsx` loads screens from `features/practice`, `features/library` and `features/scoring`. Reusable audio and UI utilities live in `shared`.
- `apps/api/src/features` contains the library and practice routes, persistence and business logic. `app.ts` wires them together. Local, container and Vercel entry points share that app.
- `packages/core` contains music, tuning, pitch filtering, take analysis and report schemas used by both apps. It has no dependency on either app.
- `tests` covers behavior across workspaces. PostgreSQL integration checks live in `apps/api/test`.

### Previous local databases

The old PGlite directory `.data` stays on disk. For a one-time import, stop the old server, back up that directory and run `sh scripts/import-legacy.sh` from the root with Node 22 installed. This reads a temporary copy, installs the legacy reader in that temporary directory, and imports songs and sessions into fresh development PostgreSQL. It refuses to replace imported songs, edited demo data or existing sessions. Imported anonymous histories remain unassigned.

## Deployment

### CSK Hub sign-in

Guests can browse and play songs, choose parts, mix voices and loop measures. Signed-in users can download source archives and use the microphone. Only editors can import or edit shared songs. Each singer can only access their own scores and takes.

Register a Hub Login Client with the `openid` scope, client secret basic authentication and callback `https://utantill.vercel.app/api/auth/callback`. Editing is granted by the exact role `utantill-admin` in the UserInfo array `https://chalmerssangkor.se/claims/utantill-roles`. If Hub does not yet send that claim, set `UTANTILL_BOOTSTRAP_EDITOR_EMAIL` to one verified editor address and enable the `email` scope before upgrading. No address has access by default. Any supplied role claim takes precedence, including an empty array. Remove the fallback once roles are available. Permissions are checked at sign-in. Sign out and back in to refresh permissions. Set these server-side variables together for each deployment.

- `UTANTILL_ORIGIN` is the public app origin, e.g. `https://utantill.vercel.app`. Register the matching origin plus `/api/auth/callback` in Hub.
- `UTANTILL_HUB_ISSUER` is `https://csk-hub.vercel.app/api/auth`.
- `UTANTILL_HUB_CLIENT_ID` and `UTANTILL_HUB_CLIENT_SECRET` come from Hub.

Without Hub configuration, deployed apps allow guest playback only. Upgrading from the hardcoded email exception invalidates existing session cookies. Sessions last 12 hours. Signing out clears the Utantill session. Rotating the client secret invalidates existing sessions.

### Docker Compose

Copy `.env.example` to `.env`. Use `openssl rand -hex 32` for POSTGRES_PASSWORD. Use hex so the password works in the connection URL. Run `docker compose up --build -d --wait`. The app listens on 127.0.0.1:4174 by default. Set APP_PORT to change the host port. Put an HTTPS proxy in front for remote microphone access. The app initializes PostgreSQL on startup. Back up the postgres volume and avoid `docker compose down -v` when keeping data.

### Vercel

Import the repository root as a single project. The root vercel.json builds both apps with Bun, serves Vite assets and routes API requests to the Node function in api/index.mjs. Set DATABASE_URL to a pooled PostgreSQL connection and configure CSK Hub as above. Use separate databases and clients for preview and production. Before the first deployment and on schema changes, run `bun run db:migrate` with DATABASE_URL set to the target database. This idempotent command creates tables, seeds the example in an empty library and backfills older imports, including printed bar numbers when the archive still yields the stored timeline. The function does not run migrations. This release adds the partial index `practice_recorded_by_singer` for history and scoring. Schedule index creation during a quiet period on larger databases.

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

Choose **Library → Add song**. Start a blank SATB or TTBB score, or open partwise MusicXML (.musicxml, .xml or .mxl) directly or inside a ZIP. Choose **Edit draft** to correct the preview. After your first edit, wait for **Draft saved on this device** before leaving. Choose **Library → Drafts on this device → Resume** to recover an unpublished score or edits to an existing one. Recovery keeps the original import file, the selected voice and beat at the last edit, and the starting revision. The library changes only when you choose **Add to library** or **Save changes**.

Drafts are stored in IndexedDB per editor. Use separate browser profiles on shared devices. Clearing browser data removes drafts. Storage failure shows a warning. Keep the tab open and save directly. If someone else saved first, **Open latest in new tab** lets you compare and manually reapply your changes. Delete the old draft after verifying the new score.

The stored JSONB score is authoritative for editing, rehearsal and new takes. Uploaded sources are archived for download. Import checks describe those original files. JSON updates and recording uploads have a 16 MiB application limit. Hosting limits can be lower. Import limits are 64 MB compressed, 128 MB unpacked, 12 MB of XML and 30,000 note events.

Scores support 1–16 named vocal lines. Named SATB parts are reordered. Two-staff tenor and bass arrangements use TTBB. Check voice names and clefs on other arrangements. The importer expands simple repeats and first and second endings. Numbered lyric lines become verses when they stand under the first verse and span at least half as many measures. Verse n is sung on the nth pass through its bars, whichever voice the source attached it to, and a printed verse number such as "2." is dropped. A song with stacked verses and no repeat marks is played through once per verse. Other lyric lines, such as Sibelius chorus or above-staff text, extend the first verse. Bar numbers refer to the expanded timeline, including a pickup. The editor and the CLI also show the printed bar and verse. Songs imported before verse support keep their timeline. Import the source again to split its verses. Meter changes and double accidentals are supported. Short overlapping divisi may be stored as chord tones or independent backing rhythms. Use **Extract divisi** to give a split its own editable line, mixer control and scoring target. Repeat for additional splits. Within an unsplit part, scoring accepts the nearest sounding pitch.

Optional MIDI files are compared with the combined score or individual lines. At least 95% of notes must agree in pitch, start (within 0.08 quarter notes) and duration (within 25% or 0.1 quarter notes). Explicit tempo events must agree within 1 BPM. Audio duration is compared with score length with a tolerance of 2% or one second. PDF metadata provides a title check. Partial and unknown matches require acknowledgement. Remove or fix mismatches before import. Optional assets are archived for reference. Practice playback always uses the synthesized score.

### Editing

Scroll the staves horizontally or drag the overview above them. Toggle individual voices to stack them, or use **All voices** to switch between the selected part and the whole choir. Click a note or rest in any visible voice. Left and right move through the line. A–G sets a pitch in the key near the current register. On a rest, choose a duration and type pitches to enter successive notes. Up and down shift by semitones. Hold Shift for octaves. **Split** divides a note into two equal attacks. **Rest** removes the selected attack without shifting the following notes. Start and length use quarter-note units. Start 1 is the first beat of the bar. A sustained note crossing a barline appears tied. Note offsets range from −100 to +100 cents. Presets assume an equally tempered chord root.

Open **Song details** to edit the title, composer, opening key or base tempo. To change key later, select a note or rest in that bar and choose **Key from bar**. This changes the notation and keyboard entry for all voices until the next key change. Existing pitches stay the same. Choose **Continue in** to remove the change.

In a repeated bar, the status line shows the printed bar and verse. **Link repeats** copies note edits to every pass through the same printed bar, and each verse keeps its own syllables. Turn it off to change one pass only.

Press L to edit a lyric under its note. Left and right select the previous or next syllable for editing. Enter or Escape leaves inline editing. Space advances, Shift+Space moves back, and a hyphen joins syllables. Paste text such as `Hal-le-lu-jah _` for five attacks. Earlier and Later shift the text from the selected note through the rest of the line. Fill blanks takes only matching onsets from the chosen source voice.

Numeric tempo changes are imported. For written directions, select the start, choose **rit.** or **accel.**, enter the target BPM and length in quarter notes, then choose **Add**. A ramp holds its target until the next mark. Use **a tempo** to set an immediate return to the base tempo. The range is 40–160 BPM. Adjusting rehearsal speed scales the complete tempo map.

Audition the selected note or chord, or play from the selection with Solo on or off. Use Cmd/Ctrl+Z to undo, Shift+Cmd/Ctrl+Z to redo, and Cmd/Ctrl+S to save. Concurrent saves check the revision. Older takes retain their own timing and pitch targets. The editor uses simplified engraving. Check complex tuplets, grace notes and articulation against the original.

### Correcting scores against their source

The [Utantill CLI](apps/cli/README.md) prints a stored score as text and turns a changeset of corrections into a plan with a reviewable diff. An agent can compare the dump with the source PDF, write the changeset and run `bun run cli plan`. The project skill `reconcile-score` describes that loop. To apply a plan, open the song in the editor, choose **Open plan**, select the plan JSON, check the listed bars and choose **Save changes**. Plans made from an older revision are refused.

### Batch import

Set DATABASE_URL to the target PostgreSQL database. Supply a JSON object mapping each reviewed filename to its lowercase SHA-256 hex digest. Files outside the manifest are ignored. Run without `--apply` to validate and count pending songs.

```sh
bun apps/api/src/db/import-musicxml.ts /path/to/scores /path/to/manifest.json
bun apps/api/src/db/import-musicxml.ts /path/to/scores /path/to/manifest.json --apply
```

The script checks every file before writing and inserts the batch in one transaction. IDs use the source file hash, so reruns preserve edits. Changed file contents produce a new ID. Check for previous manual imports separately because the web UI assigns random IDs.

## Data

Hono serves an OpenAPI description at /api/openapi.json. Drizzle stores songs and practice sessions in PostgreSQL. The server checks ownership using the verified Hub issuer and subject. Old anonymous scores and audio remain stored separately and cannot be claimed by signing in.

## Recording and intonation

Choose **Record** in the playback controls to enable the microphone and start recording. Stop and choose **Recorded · Review** to open the song in Scoring. Finishing the piece, restarting, switching parts or completing a loop also saves the current take. Closing a tab with an unfinished take can lose it. Recording continues between loop passes. Stopping releases the microphone unless it was already enabled in settings.

**Scoring** suggests bars to loop and lists songs with synced takes or playback history in this browser. Open a song for its pitch charts and recordings. **Clear all recordings from browser** removes local audio for that song only. Scores and pending score uploads remain.

In the song’s **Recordings** section, use **All parts** to play your voices together. Record each part of the same score revision from the same starting beat at the same rehearsal speed. Pauses and written tempo ramps are supported. Takes with skips or manual speed changes are excluded. The mix picks the highest-scoring compatible take for each part in this browser. It uses an unscored take only if that part has no scored take. Ties favor the longest shared passage, then the newest take. Playback ends when the shortest selected take ends. Expand **Recordings in this mix** to see which takes are playing.

Finished takes are staged locally before uploading score data. Pending uploads retry on reconnect and startup. **Scoring → Retry sync** retries immediately. The browser skips rejected uploads (400, 413 or 422) during later loop passes until a manual retry or reload. A deployment size limit or invalid score may require a server change. The database migration adds the unique practice_upload index so retrying after a lost response cannot duplicate a take. The browser stores mono PCM in a separate IndexedDB database per singer at this origin. Use separate browser profiles on shared devices because anyone with direct access to browser storage can inspect local audio. Changing browser profiles, hostnames or ports will not carry recordings across. Clearing browser storage can remove them. The trash button in a review removes local audio while retaining the score. The server receives signed pitch errors and timing segments, never voice audio. Earlier summary-only sessions cannot be reconstructed.

The pitch detector checks isolated octave jumps against adjacent readings on the same note. A single octave glitch that immediately returns to the previous pitch is skipped. Sustained octave changes still count. The tuner and review line lightly smooth small fluctuations for display only.

The piano roll shows orange target bars and your detected pitch on a shared chromatic scale. Use the zoom buttons to adjust the time window. Click anywhere on the roll to seek. Choose either track independently or hear both. A semitone is 100 cents. Each stable voiced sample earns max(0, 100 minus absolute error in cents). Scores average these points, ignoring silence and short transitions. Mean signed error indicates sharp or flat bias. Mean absolute error shows typical distance without cancellation. This measures intonation on detected notes, not coverage or rhythm.

## Delay test

Pause playback. Open **Practice settings → Sing on the beat** and start the test while wearing headphones. Listen to one bar of four clicks at 75 BPM. Sing four short “da” syllables on the next four clicks. Follow the sound and leave a gap after each syllable. The app checks for at least three consistent voiced attacks and suggests their median timing offset. The estimate assumes you sing on the beat, so your own timing affects it. Choose **Use** to save it for this browser. The mic samples used by the test stay in memory only during calibration.

For a separate acoustic measurement, select **Earpiece test**. Take off the headphones, hold one earpiece next to the active mic and choose Test delay. The app correlates three short sweeps with the input. It accepts results within 15 ms of one another and offers the median as a saved setting. The 0–600 ms estimate includes playback and capture latency. Retest after changing devices or audio routing. If isolation or processing suppresses the sweeps, use the manual adjustment.
