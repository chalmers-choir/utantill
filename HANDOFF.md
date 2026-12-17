# Score editor and practice handoff

Start with the [README](README.md) for setup, controls and deployment. The active code is under `apps/web`, `apps/api` and `packages/core`. Run commands from the repository root. Use Bun and Docker, then `bun run dev` and open http://127.0.0.1:5173. Dev login → Local Alice has editor access. Local Bob is a singer. Use separate browser profiles to test multiple singers.

## Product priorities

Keep the staff and the selected musical position visible. A conductor should be able to fix one line, check it against the choir and continue entering lyrics without hunting through dialogs. Preserve compact controls, readable staff spacing and keyboard entry. On phones, check the width of the staff, toolbar wrapping, the mixer and the reachability of the transport.

## Editor

- `apps/web/src/features/library/ImportSong.tsx` opens a blank score or a MusicXML, MXL or ZIP preview. After the first change, `useDraft.ts` backs up edits in account-specific IndexedDB after 450 ms of inactivity. `draftStore.ts` checks a version token on each write and deletion. `Drafts.tsx` lists and restores these copies with the original revision and import file. The server parses the source again on publication to validate the archive and establish the original timeline, then applies the edited content.
- `apps/api/src/features/library/routes.ts` handles preview, publication, blank creation and revision-checked updates. The JSONB score in `songs.score` is authoritative after publication. Keep archived sources unchanged. Existing songs and the older offsets-only update path still work. A track update keeps an omitted voice list, clef list, tempo map or backing, and null removes it. The editor always sends all four. For new fields, check the import, create, update and response schemas as well as the shared TypeScript type. Never silently overwrite a 409 conflict.
- Imports store `writtenBars`, the written measure behind each played bar, and `barLabels`, the printed measure numbers. `packages/core/src/passes.ts` derives verses, printed numbers and linked repeats from them. The editor never adds or removes bars, so the mapping stays valid. Blank scores have neither field.
- `packages/core/src/notation.ts` and `changeset.ts` define the text dump, changesets and plans used by `apps/cli`. Keep them in step with the [CLI README](apps/cli/README.md). The editor validates an opened plan with `planSchema` and its revision before applying it as one undoable edit.
- `packages/core/src/music.ts` defines Song and VoiceNote. Positions and durations use quarter notes. Bars and voice indices are zero-based in data. The UI starts at one. The final boundary is the score end. Keep each line sorted and monophonic. Gaps are rests. A tied note stays one event even across bars. Validate changes with `scoreProblem` in `edit.ts`.
- `EditSong.tsx` owns selection, history, preview and saving. Preserve immutable track edits so undo remains safe. `Staff.tsx` displays stacked voices on a shared scroll timeline with inline lyric editing. `Lyrics.tsx` handles underlay, shifts and copying at equal attacks. `Voices.tsx` handles duplication, removal and extraction. `TempoEditor.tsx` edits the shared tempo map.
- `keySignature.ts` handles spelling and accidental state. Keep MIDI, diatonic line and name consistent. Explicit spelling preserves an editor's enharmonic choice. `apps/web/src/features/practice/engraving.ts` and `Symbols.tsx` are shared between the editor and practice. Keep display fragments mapped to the original note index.
- Voice names fall back to SATB or TTBB on legacy scores. Named lines support 1–16 parts. Aligned splits may live in `extra`, independent rhythms in `backing`. Extract a split to give it a dedicated staff and scoring target. Removing a voice must also remap backing channels. Renaming a voice affects links and grouping of future recordings.

## Practice, recording and scoring

- `packages/core/src/tempo.ts` integrates BPM over score beats and maps seconds back to beats. A mark with equal start and end changes tempo immediately. A ramp holds its target afterward. Use this clock for synthesis, seeking, recording, review and mix alignment. Check a seek into a ramp at a reduced rehearsal speed.
- `apps/web/src/features/practice/engine.ts` schedules on the Web Audio clock. `PracticePage.tsx` owns route state and cleanup. `Layout.tsx` drives the practice tick. Editor preview uses a separate Practice instance. Stop it on edits and unmount. Click and cue channels follow all vocal channels.
- `packages/core/src/take.ts` maps transport segments to passages and computes split targets. `pitchFilter.ts` handles octave glitches. The stored frame contains time and cents relative to the main pitch. Preserve the split offset when reconstructing sung pitch. Review uses the take's own score and timing snapshot. Older takes may lack a tempo map. In `apps/api/src/features/practice/scoring.ts`, matching by onset, pitch and duration prevents an inserted note from shifting later results.
- `apps/web/public/capture.js` timestamps microphone blocks. `shared/audio/capture.ts` assembles local PCM. `features/practice/session.ts` stages finished takes in singer-specific IndexedDB under string keys. After the server acknowledges the score, a transaction moves the clip to its numeric recording ID. Audio stays on the device. Retries use the same clientId. Startup and reconnect trigger retries. Unfinished takes and blocked or full browser storage still need care.
- The migration creates the final schema directly. It has no upgrade steps or backfills, so a database created before 2026-12-17 needs a reset. On 2026-12-17 linked Vercel production was reset: its tables were recreated from this migration and every song was re-imported from the reviewed Hub export with the same ids, except 137. Ave Maria and three songs with saved edits (135.II, 135.III and 145. Kyrie Eleison), whose rows were kept as they were. Earlier takes were removed. No separate Vercel preview database is configured. For another deployment, run `bun run db:migrate` with the intended DATABASE_URL before serving traffic. The function does not migrate on startup.

## Verification

Run `bun test tests`, `bun run test:integration`, `bun run build` and `git diff --check`. Integration tests use a disposable schema in local PostgreSQL. Start with `tests/editor.test.ts`, `tests/musicxml.test.ts`, `tests/keySignature.test.ts`, `tests/practice.test.ts`, `tests/scoring.test.ts` and `apps/api/test/integration.ts`.

Manual checks for changes that cross these boundaries

1. Create a blank score, type A–G into rests and reopen it. Import the example ZIP separately. Edit the draft before publishing, then confirm the archived source still downloads.
2. Enter a sharp, cancel it in the same bar, cross a barline and change clef. Check both staves. Split a note, paste hyphenated lyrics, undo and redo, then save. Try saving an older copy from a second tab.
3. Extract or duplicate a fifth line. Verify solo, mixer, share link, count-in and scoring on that line. Check a rest and a held note across a barline.
4. Add rit., accel. and a tempo. Seek into a ramp, change speed and loop a mixed-meter bar. Compare heard attacks, cursor and review trace.
5. Record, stop and open Recorded · Review. Simulate a lost response after the server commits, then reload. Expect one server take and playable local audio. Test a physical microphone and headphones on the target devices before drawing conclusions about latency.

## Follow-up work

- Add a comparison tool for conflicting revisions. The current recovery flow opens the latest revision alongside a local draft for manual reconciliation.
- Check dense chords, adjacent accidentals and uncommon tuplets against real choir exports. Engraving is simplified. Text-only tempo directions require manual entry.
- 137. Ave Maria predates the current importer and has no printed bar numbers. Its source fails with “Overfull measure 26”, so it cannot be imported again until the export is fixed.
- Verses are expanded into passes rather than stored as lyric lines. A section with more verses than the rest of the song, or verses printed for only part of a repeat, can still map wrongly. Correct those with the CLI or re-export the source. Running every file of the reviewed Hub export through the importer before and after verse support changed the timeline of 51 of 152 songs and the first-pass lyrics of 67. Spot checks found corrections rather than losses.
- Test device removal, background tabs, storage quota and long recordings on Safari and Chromium with real hardware. The browser smoke test used a synthetic E4 input. Scoring shows rejected and pending counts separately. Add per-take recovery and export.
