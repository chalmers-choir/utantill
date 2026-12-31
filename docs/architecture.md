# Architecture

| Workspace       | Responsibility                                                           |
| --------------- | ------------------------------------------------------------------------ |
| `packages/core` | How music is represented, checked, edited, played and scored             |
| `apps/api`      | HTTP, sign-in, permissions, PostgreSQL, source archives and the importer |
| `apps/web`      | Library, editor, sheet view, practice, recording and review              |
| `apps/cli`      | Prints stored scores and plans corrections                               |

The core depends only on Zod. It can't use a database, HTTP, browser or Node APIs: its `tsconfig.json` leaves those types out, and `tests/music/boundary.test.ts` checks its imports. It also holds the contracts the API and web app share (`api.ts`, `report.ts`), because they are made of musical types. Contracts may import musical modules, never the reverse.

The API validates requests with Zod and serves OpenAPI at `/api/openapi.json`. The Hey API generated browser client follows that contract; the core package still owns the musical/domain types and score validation. Sign-in redirects, sign-out forms and file download links remain browser navigation rather than JSON requests.

## The score

**The written `Score` is the only authority.** It is defined in `packages/core/src/score/types.ts` and stored in `songs.score`. Everything else is computed from it and never saved back.

```text
MusicXML ─ parse ─ interpret ─┐
Editor, CLI changeset ────────┼─► Score ─┬─ toMei ──► sheet view (Verovio)
Old expanded format ──────────┘ (stored) ├─ dumpScore ──► CLI
                                         └─ unroll ─► Performance ─┬─ practice notation
                                                                   ├─ playback and phrases
                                                                   └─ scoring targets ─► take
```

A score is stored as printed:

- **Measures** appear once. Repeats, endings, segno, coda, Fine and D.C./D.S. are marks on them. Labels are the printed numbers and may repeat or be missing.
- **Positions** are integer ticks from the start of the measure, 10080 per quarter note. That divides evenly for triplets, quintuplets, septuplets and 128th notes, so nothing drifts.
- **Pitches** keep their spelling: F♯ and G♭ differ, though they sound the same.
- **Parts** are staves. The first voice is the main line. Other voices are divisi with their own rhythm. Extra pitches on one note are divisi with the same rhythm.
- **Lyrics** sit on notes by verse number.
- **Ids** of measures, voices and notes are stable. Comments point at them.

`scoreProblem` in `validate.ts` rejects an unusable score on every save and import.

### Played order

`unroll` turns the score into a `Performance`: measures in the order they are heard, with times in quarter notes. It is the only place that interprets repeats, verses and ties, so notation, sound and scoring can't disagree about them.

- A backward repeat returns to the last forward repeat. An ending plays only in the passes it lists.
- After D.C. or D.S., repeats are not taken again and endings play their last pass.
- `throughs` plays the whole form several times, for verses stacked without repeat signs.
- Pass _n_ through a measure sings verse _n_ unless `verseMap` says otherwise. A voice without that verse sings its lowest one.
- A tie extends the note, unless the current verse has a syllable on the next one.

`tempoClock` in `tempo.ts` is the only conversion between beats and seconds. Changing the practice tempo scales every mark. When the music jumps back, for a repeat, D.C., D.S. or the next of the `throughs`, `unroll` restores the tempo the target measure had the first time. A rit. at the end of a verse therefore never slows the next one. Going forward the tempo carries on, also past a skipped ending and into the coda.

`tests/music/invariants.test.ts` checks that the engraving, played timeline and scoring targets describe the same written notes.

## Import

`apps/api/src/features/library/import` works in stages:

1. `parse.ts` reads MusicXML or MXL faithfully, without guessing.
2. `interpret.ts` applies named rules, for example which staves are voices and where divisi begins. Each records a decision that an editor can override in the preview.
3. The result is validated and unrolled.
4. `checks.ts` compares any MIDI, audio and PDF files in the bundle with the unrolled score. A mismatch blocks saving.

The upload is archived unchanged, so a song can be imported again after the rules improve.

## Performance evaluation

The browser detects pitch while the singer records. Each frame is a time and the distance in cents from the note that should sound. Audio never leaves the browser.

- **Pitch:** each frame earns 100 points minus its error in cents, never below 0. Accuracy is the average over frames where a pitch was heard, so silence isn't penalised. Within 15 cents counts as in tune.
- **Divisi:** either pitch is right. The closest one is used. A divisi line chosen as its own part is scored alone.
- **Octaves:** a brief jump of an octave that returns to the same pitch is treated as a detection error (`pitchFilter.ts`).
- **Missed notes:** in the report, a note counts as attempted after 3 frames and as missed below 85 points.
- **Timing:** microphone delay is measured per singer and removed. Rhythm isn't part of the score. **Tap the rhythm** checks it separately.

A take stores its own copy of the sung line, bar boundaries and tempo, plus segments that map recording time to beats across seeks, loops and tempo changes. Editing or deleting a song therefore never changes an old review. Reports combine takes by song and part, and only merge notes whose start, length and pitch still match.

## Practice feature

`apps/web/src/features/practice` keeps the page and its controls at the top level.

| Folder        | Holds                                                                            |
| ------------- | -------------------------------------------------------------------------------- |
| `audio`       | The `Practice` engine (playback, recording and live scoring) and pitch detection |
| `calibration` | Sound settings, microphone check and delay measurement                           |
| `session`     | The shared engine instance, upload queue and visit history                       |
| `notation`    | The scrolling score, also used by the editor                                     |
| `modes`       | The rehearsal modes, their picker and the lyric phrases they use                 |

Clefs, noteheads and other symbols come from a small cut of the Bravura font in `shared/music`. Its `music.css` says how to add one.

Modes use the shared engine and never each other. The engine knows nothing about modes or React.

## Investigating a wrong score

Work from the source towards the symptom and stop at the first step that is wrong.

1. **Is the file wrong?** Open the original in a notation program. Signed-in users can download it from the song.
2. **Is the import wrong?** Run `bun run cli lint FILE` for the decisions and `bun run cli dump FILE` for the result. Wrong here but right in the file points at `parse.ts` or `interpret.ts`.
3. **Is the stored score wrong?** Run `bun run cli dump SONG-ID`. Wrong only here means an edit. Correct it in the editor or with a [changeset](../apps/cli/README.md#changesets).
4. **Is the order wrong?** The dump's `form` line lists the measures as played. Right measures in the wrong order, or the wrong verse, points at `unroll.ts`.
5. **Is the display wrong?** If only the sheet view is wrong, look at `mei.ts`. If only practice or the editor is, look at `notation/engraving.ts`.

Reproduce the problem as a few measures in `tests/music` before fixing it, then run the [corpus](development.md#corpus).
