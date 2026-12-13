# Utantill

Run `pnpm install` and `pnpm dev` with Node 22 and pnpm 10. Open http://127.0.0.1:5173/ or the address printed by Vite. The API listens on 127.0.0.1 port 4174. After `pnpm build`, `pnpm start` serves the UI and API together on that port. Run `pnpm test` for timing, pitch and scoring tests.

## Rehearsal

Choose your part, put on headphones, enable the microphone and press Play. The four-beat count-in plays your starting pitch over the first two clicks, even if your part is muted in the mixer. The final two clicks leave room to breathe. Use the mixer to learn your part in isolation and then practise with the remaining voices. Click a note or use the timeline to seek. Scroll the mouse wheel, swipe horizontally or drag the score and review roll to move the playback scrubber. Restart clears the score. Settings include timing compensation for delayed headphone audio. Microphone access requires localhost or HTTPS and a host browser that grants capture permission.

The demo uses a custom SATB setting of Beethoven’s Ode to Joy with the first verse of Henry van Dyke’s Joyful, Joyful, We Adore Thee. The score, synthesizer, and pitch detector share one timeline.

## Library and import

Choose **Library → Import song**. Upload a ZIP with exactly one score-partwise MusicXML file (.musicxml, .xml or .mxl). An example ZIP is linked on the import page. The server keeps the original ZIP and a normalized JSONB score. Limits are 64 MB compressed, 128 MB unpacked and 12 MB for the XML.

Use four single-note vocal lines with a fixed meter and tempo (40–160 quarter notes per minute, default 88). Named SATB parts are reordered. Other lines follow staff and voice order. Two-staff tenor and bass arrangements use TTBB. The importer expands simple repeats and first and second endings. Bar numbers refer to the expanded timeline, including a pickup. Notes beginning together can share a lyric. Extra pitches on a chord play in the backing track. Scoring and tuning use its main note. The practice notation is simplified. Check the original for more complex rhythm, articulation, divisi and verse assignments.

Optional MIDI files are compared with the combined score or individual lines. At least 95% of notes must agree in pitch, start (within 0.08 quarter notes) and duration (within 25% or 0.1 quarter notes). Explicit tempo events must agree within 1 BPM. Audio duration is compared with score length with a tolerance of 2% or one second. PDF metadata provides a title check. Partial and unknown matches require acknowledgement. Remove or fix mismatches before import. Optional assets are archived for reference. Practice playback always uses the synthesized score.

Choose **Edit** to change title, composer, tempo or individual note offsets from −100 to +100 cents. Presets are rounded deviations from equal temperament relative to an unadjusted chord root. Audition a note or chord, then save. Changes apply to cue, synthesis, pitch scoring and review. Each new take includes its own part and tuning snapshot. Existing reviews retain their original targets.

The local demo permits editing by default. Set ADMIN_TOKEN before launch to require a bearer token for imports and edits. This does not restrict reads. Use access controls and HTTPS before sharing a deployment.

## Data

Hono serves an OpenAPI description at /api/openapi.json. Drizzle stores session summaries in PGlite under .data by default. Set DATABASE_URL to connect to a PostgreSQL server instead. A random browser identifier provides separate histories for the demo. This identifier does not authenticate users.

## Recording and intonation

Choose **Record** and then Play to store the microphone locally. Pause and choose **Save & review**, or open History directly. Finishing the piece, restarting, switching parts or completing a loop also saves the current take. Closing a tab with an unfinished take can lose it. Record stays armed across takes until toggled off, mic disconnection or leaving practice.

The browser stores mono PCM in IndexedDB at this origin. Changing browser profiles, hostnames or ports will not carry recordings across. Clearing browser storage can remove them. The trash button in a review removes local audio while retaining the score. The server receives signed pitch errors and timing segments, never voice audio. Earlier summary-only sessions cannot be reconstructed.

The pitch detector checks isolated octave jumps against adjacent readings on the same note. A single octave glitch that immediately returns to the previous pitch is skipped. Sustained octave changes still count. The tuner and review line lightly smooth small fluctuations for display only.

The piano roll shows orange target bars and your detected pitch on a shared chromatic scale. Use the zoom buttons to adjust the time window. Click anywhere on the roll to seek. Choose either track independently or hear both. A semitone is 100 cents. Each stable voiced sample earns max(0, 100 minus absolute error in cents). Scores average these points, ignoring silence and short transitions. Mean signed error indicates sharp or flat bias. Mean absolute error shows typical distance without cancellation. This measures intonation on detected notes, not coverage or rhythm.

## Delay test

Pause playback. Open **Practice settings → Sing on the beat** and start the test while wearing headphones. Listen to four bars of four clicks at 75 BPM. Sing four short “da” syllables on the next four clicks. Follow the sound and leave a gap after each syllable. The app checks for at least three consistent voiced attacks and suggests their median timing offset. The estimate assumes you sing on the beat, so your own timing affects it. Choose **Use** to save it for this browser. The mic samples used by the test stay in memory only during calibration.

For a separate acoustic measurement, select **Earpiece test**. Take off the headphones, hold one earpiece next to the active mic and choose Test delay. The app correlates three short sweeps with the input. It accepts results within 15 ms of one another and offers the median as a saved setting. The 0–600 ms estimate includes playback and capture latency. Retest after changing devices or audio routing. If isolation or processing suppresses the sweeps, use the manual adjustment.
