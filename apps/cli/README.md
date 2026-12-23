# Utantill CLI

Compare a stored score with its source and plan corrections, in the spirit of `terraform plan`. The CLI only reads. An editor applies a plan in the browser, which keeps sign-in, revision checks and undo where they already are.

```sh
bun run cli songs --find "du gamla"
bun run cli dump <song-id> > song.txt
bun run cli dump arrangement.mxl          # a local file, through the importer
bun run cli plan fixes.yaml               # writes fixes.plan.json and fixes.plan.html
bun run cli lint arrangement.musicxml     # check a file before import
```

Songs are read from the database in `DATABASE_URL` when it is set (table `songs`, columns `score` and `revision`). Otherwise the CLI reads the app's public API: `--env local` reads `bun run start`, `--env dev` reads `bun run dev`, and the default is production. A song can also be a local file: MusicXML (`.musicxml`, `.xml`, `.mxl`) or a ZIP goes through the importer, and `.json` is a stored score or song record. Run `bun run cli --help` for every option.

To apply a plan, open the song in the editor, choose **Open plan** and select the plan JSON. The editor refuses a plan made from another revision, applies the plan's changeset as one undoable edit and lists each changed bar. Check them, play them and choose **Save changes**.

## Reading a dump

The dump shows the score as written: one block per written measure, in printed order. Repeats, endings and jumps are marks on the measures, and verses are lyric lines under the notes. The header's `form` line lists the order the measures are played in.

```
# form: 1-8, 1-6, 7a-8a, 9-16

bar 8a · 4/4 · ending 1 · :|
  Tenor 1          notes     F#4/q D4/e D4/e D4/q E4/e F#4/e
                   words v1  tro- nar på min- nen från
                   words v2  forn- sto- ra da’r, då__ _
  Tenor 1 (divisi) notes     r/h A4/h
  Piano (accompaniment) notes  [C3 G3]/w
```

A bar is addressed by its printed label. Where a label is printed more than once, or is missing, the dump writes `#n`, the measure's position in the written score, and shows the label beside it. Divisi voices are listed only in the bars where they sing. The header line of each bar shows the active meter, a printed key, `length` for a pickup or short bar, and the marks: `|:`, `:|` (`:| x3` for three passes), `ending 1,2`, `segno`, `coda`, `to coda`, `fine`, `D.C.`/`D.S.` with `al fine` or `al coda`, tempo marks and `pass 2 sings v1` verse overrides.

| Token           | Meaning                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| `E4/q`          | Pitch and duration. Accidentals are `#`, `b`, `##`, `bb`. The spelling is kept as written.                  |
| `r/h`           | Rest                                                                                                        |
| `[C4 E4]/q`     | Aligned divisi chord. The first pitch is the main line.                                                     |
| `G4/q~`         | Tied into the next note of the voice, which must have the same pitch                                        |
| `w h q e s t x` | Whole to 64th. Add `.` or `..` for dots, or give quarter-note values such as `1/3` (triplet eighth) or `3`. |
| `words vN`      | Verse N, one token per note in order                                                                        |
| `_`             | A note without a syllable in this verse                                                                     |
| `Glo-`          | The word continues on the next syllable                                                                     |
| `day__`         | Extender: the vowel is held over the following notes                                                        |
| `a‿e`           | Two words sung on one note                                                                                  |

## Changesets

```yaml
format: utantill-changeset/2
song: musicxml-9327a488… # from the dump header
revision: 1 # from the dump header; plan refuses another revision
changes:
  - why: "PDF p. 1, system 2: verse 2 under the tenor staff"
    voices: [Tenor 1, Tenor 2]
    bars: 2-3
    verse: 2
    words: "tro- nar på min- nen från | forn- sto- ra da’r, då"
  - why: "PDF p. 1, bar 4: Bass 2 has G2 on beat 2"
    voices: Bass 2
    bars: 4
    notes: "C#3/q G2/e A2/e G2/e G2/e F#2/e. B2/s"
  - why: "PDF p. 2: the repeat is played three times"
    bars: 16
    form: { repeatEnd: 3 }
  - why: "PDF p. 2: the last time through sings verse 1 again"
    bars: 9-16
    sing: [{ pass: 3, verse: 1 }]
```

Each change needs `why`, `bars` and at least one of `notes`, `words`, `form` or `sing`.

- `why` cites where the correction comes from. Reviewers check it.
- `bars` is a printed label or a range, such as `4`, `9-12` or `7a-8a`, or written positions such as `#14` or `#14-#15` where a label repeats.
- `voices` is needed for `notes` and `words`: a voice name or id from the dump, a list of them, or `all` for every vocal voice.
- `notes` replaces every note and rest of the voices in the bars, bars separated by `|`. Each bar must add up to its length. A note keeps the id, syllables and tuning of the note it replaces at the same onset; syllables on onsets that disappear are dropped, so check the words in the diff. A tie into or out of the change must join equal pitches.
- `words` sets one verse, given by `verse`, with one token per note. Separate bars with `|` to have each bar's count checked. Hyphens and extenders follow the dump tokens, and the syllable after the change is adjusted to continue or start a word.
- `form` sets marks on each bar in the range: `repeatStart`, `segno`, `coda`, `toCoda` and `fine` take `true` or `false`; `repeatEnd` takes the total number of passes or `null`; `ending` takes a list of passes such as `[1, 2]` or `null`; `jump` takes `{ to: start | segno, until: end | fine | coda }` or `null`.
- `sing` replaces the verse overrides of the bars: on the given pass through a bar, sing the given verse instead of verse = pass. `sing: []` removes them.

Changes apply in order, so a later change can set the words of notes an earlier one rewrote. Measures, meters, keys, tempi, parts and voice names stay as stored. Change those in the editor, or import the source again.
