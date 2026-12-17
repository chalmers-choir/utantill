# Rewrite roadmap

Branch `rewrite/written-score-model`. Ticked items are merged on the branch. The goal is a written-score data model with a computed performance, a staged importer, comments, and a clean initial schema. Production is reset and re-imported at the end.

## Decisions

- The score is stored as written: measures, form marks, verses as lyric lines. The played timeline is computed by `unroll(score)` and never edited directly.
- No MusicXML export.
- No revision history. A `revision` counter remains on each song only to refuse stale saves (409). Takes keep their own snapshot of the notes they were sung against.
- Time is stored in integer ticks, 10080 per quarter note. That divides evenly for triplets, quintuplets, septuplets and 128th notes. Floats appear only at the audio boundary.
- Source files go through a swappable `BlobStore` module. Vercel Blob is used in production and the filesystem locally and on a future VPS. The database keeps the content hash and metadata.
- The reviewed import corpus (152 MusicXML files) stays outside the repository. Snapshot tests read it from `UTANTILL_CORPUS` and are skipped without it.
- QUALITY.md lists suggestions, not commitments.

## Phase 0 · Setup

- [x] Feature branch, roadmap, draft PR
- [x] Mark QUALITY.md as suggestions

## Phase 1 · Core model (`packages/core/src/score`)

- [x] Ticks and duration helpers (`ticks.ts`)
- [x] Spelled pitch `{step, alter, octave}` with derived MIDI and staff line (`pitch.ts`)
- [x] `Score` types and zod schema with `schemaVersion`
- [x] Measures with label, time, key and pickup; derived bar positions
- [x] Parts with stable ids, roles (voice or accompaniment) and voices; chords for aligned splits; `divisiOf` for independent splits
- [x] Structured lyrics per verse: syllabic and extender
- [x] Form marks: repeats with counts, voltas, segno, coda, fine, D.C. and D.S.; verse overrides per measure and pass
- [x] `unroll(score)` → `Performance` with references back to the written measure, event and verse
- [x] Validation (`scoreProblem`)
- [x] Legacy expanded `Song` → `Score` converter, for songs whose sources cannot be reimported

## Phase 2 · Importer

- [ ] Stages: parse (faithful) → interpret (named decisions) → validate → unroll
- [ ] Decisions listed in the import preview with overrides (verse lines, divisi, accompaniment, part roles)
- [ ] D.C., D.S., coda and fine
- [ ] Accompaniment parts kept out of the vocal line limit and scoring
- [ ] MIDI, audio and PDF checks against the unrolled performance
- [ ] `bun run cli lint <file>` with fix hints for MuseScore and Sibelius
- [ ] `scripts/convert-mscz.sh` batch conversion with the MuseScore CLI
- [ ] Corpus snapshot harness (`bun run corpus`)

## Phase 3 · Storage and API

- [ ] Drizzle schema module and one squashed initial migration (drizzle-kit)
- [ ] `BlobStore` interface with Vercel Blob and filesystem implementations
- [ ] Tables: songs, sources (content-addressed), import runs, takes (binary frames), comments, setlists, setlist songs
- [ ] Per-song visibility (public, members, editors)
- [ ] Comments API anchored to the song, a measure (all voices or one) or an event
- [ ] Setlists API
- [ ] Integration tests

## Phase 4 · Web

- [ ] Practice and scoring read the unrolled performance
- [ ] Editor edits the written score: verses as lyric lines, divisi voices, verse mapping override
- [ ] Import preview with decisions and overrides
- [ ] Comments on song, bar and note in practice and editor
- [ ] Help page: preparing scores for import
- [ ] Setlists and visibility in the library

## Phase 5 · Engraving

- [ ] Verovio sheet view rendered from MEI generated from the score

## Phase 6 · CLI and docs

- [ ] Text dump and changesets address written measures and verses
- [ ] Update the `reconcile-score` skill
- [ ] README and HANDOFF updated

## Phase 7 · Production

- [ ] Reimport corpus; convert songs that cannot be reimported (137. Ave Maria) and the three edited songs from their stored rows
- [ ] Reset production database, apply the initial migration, load songs, verify
