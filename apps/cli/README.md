# Utantill CLI

Compare a stored score with its source and plan corrections, in the spirit of `terraform plan`. The CLI only reads from the app. An editor applies a plan in the browser, which keeps sign-in, revision checks and undo where they already are.

```sh
bun run cli songs --find "du gamla"
bun run cli dump <song-id> > song.txt
bun run cli plan fixes.yaml        # writes fixes.plan.json and fixes.plan.html
```

Run `bun run cli --help` for every option. `--env local` reads `bun run start`, `--env dev` reads `bun run dev`, and the default is production.

To apply a plan, open the song in the editor, choose **Open plan** and select the plan JSON. The editor checks that the plan was made from the current revision, loads the corrected lines as one undoable edit and lists each changed bar. Check them, play them and choose **Save changes**.

## Reading a dump

```
bar 13 · printed 2 · verse 2 of 2 · 4/4
  Tenor 1  notes  F#4/q D4/e D4/e D4/q E4/e F#4/e
           words  tro- nar på min- nen från
```

Played bars expand repeats and verses. A strophic song without repeat marks is played once per verse, so printed bar 2 is heard again as played bar 13 with the second verse. Lines marked read-only are independent divisi rhythms that changesets cannot change.

| Token | Meaning |
| --- | --- |
| `E4/q` | Pitch and duration. Accidentals are `#`, `b`, `##`, `bb`. |
| `r/h` | Rest |
| `[C4 E4]/q` | Divisi chord. The first pitch is the main line. |
| `G4/q~` | Tied into the next bar |
| `~/q` | The held part of a note tied from the previous bar |
| `w h q e s t` | Whole to 32nd. Add `.` or `..` for dots, or give quarter-note values such as `1/3` or `1.5`. |
| words | One syllable per attack, in order. `_` is an attack without a syllable. Hyphens end a syllable that continues. `‿` joins words sung on one note. |

## Changesets

```yaml
format: utantill-changeset/1
song: musicxml-9327a488…      # from the dump header
revision: 1                   # from the dump header; plan refuses a newer song
changes:
  - why: "PDF p. 1, system 2: verse 2 under the tenor staff"
    voices: all
    bars: 2-3
    verse: 2
    lyrics: "tro- nar på min- nen från | forn- sto- ra da’r, då"
  - why: "PDF p. 1, bar 4: Bass 2 has G2 on beat 2"
    voices: Bass 2
    bars: 4
    notes: "C#3/q G2/e A2/e G2/e G2/e F#2/e. B2/s"
```

Each change needs `why` and `voices`, one of `bars` or `played`, and `notes`, `lyrics` or both.

- `why` cites where the correction comes from. Reviewers check it.
- `voices` is `all`, a voice name or a list of names from the dump.
- `bars` uses printed numbers, such as `4` or `9-12`. `verse` picks the pass through printed bars that are heard more than once. Use `played: 13-14` for bars the printed numbering cannot reach, such as a duplicated label.
- `lyrics` sets one syllable per attack. Separate bars with `|` to have each bar checked. The plan fails when a bar's syllables and attacks differ. Lyrics for a repeated bar need `verse`.
- `notes` replaces every note and rest in the bars, separated by `|`, and each bar must add up to its length. Notes keep the syllable and tuning of the note they replace at the same onset. Without `verse`, a note change applies to every pass through the printed bars, because a repeat repeats them. A tie into a bar outside the change is refused. Include that bar.

Changes apply in order, so a later change can set the lyrics of notes an earlier one rewrote. Bar structure, meters, keys, tempi and voice names stay as stored. Change those in the editor, or import the source again when the verse structure is wrong.
