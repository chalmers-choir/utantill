---
name: reconcile-score
description: Correct a Utantill song against its source sheet music (usually a PDF). Use when lyrics or notes in an imported song are wrong, misplaced or missing, or when asked to proofread a song in the library.
---

You proofread a stored score against its source and produce a plan for a human to approve. The CLI only reads. The user applies the plan in the editor. The changeset format, the dump notation and the apply steps live in [`apps/cli/README.md`](../../../apps/cli/README.md). Read it first.

The stored score is the score as written, like the PDF: each printed bar appears once, repeats and endings are marks on the bars, and each verse is its own lyric line (`words v1`, `words v2`, …) under the notes. You compare printed bar with printed bar. The played order is derived and shown only in the dump's `form` line.

1. **Find the song.** Ask which environment holds it if the user has not said. Use `DATABASE_URL` for a database, or `--env`. Run `bun run cli songs --find <title>`, then dump the whole song to a scratch file with `bun run cli dump <id>`. Done when you hold the dump and know its revision.

2. **Check the structure.** Read the PDF page by page and map its printed bar numbers to the dump's bar labels (`#n` where a label repeats). Before any detail, compare the form: repeat signs and pass counts, volta brackets, segno, coda, D.C./D.S. and Fine, and the number of verses under each passage. Read the `form` line and check that the played order matches how the PDF is performed. Repeat marks, endings and verse overrides can be fixed with `form` and `sing` changes. Missing or extra bars, wrong meters or keys, a wrong number of parts and voices that belong to another staff can't be fixed in a changeset. Stop and tell the user: the fix is a new import or an edit in the editor.

3. **Compare every bar.** Walk the printed bars in order. For each bar and voice, compare each verse's words first, then pitches and rhythm. Divisi voices are listed only where they sing. Record each discrepancy with its page and system. Done when every printed bar × voice × verse is either confirmed or recorded. Rate each note discrepancy as certain or unsure. Vision reads lyrics more reliably than dense four-part pitches. List unsure readings as questions for the user and leave them out of the changeset.

4. **Write the changeset.** Save a YAML changeset beside the dump. Group neighbouring bars that share a cause into one change, and cite the source in `why`. Give `words` with `verse` and `|` bar checks, so a misalignment fails loudly. A note change applies to every pass through the bar, as in the PDF.

5. **Plan.** Run `bun run cli plan <changeset>`. Fix every error the plan reports and run it again until it writes the plan. Then read the printed diff once more against the source: each changed line should match the PDF exactly. Check that note changes did not drop syllables.

6. **Ask for approval.** Show the user the plan summary, the path to the `.plan.html` diff and your open questions. Tell them how to apply it: open the song in the editor, choose **Open plan**, select the `.plan.json`, review the listed bars and choose **Save changes**. Update the changeset and re-plan for any correction they ask for. If someone saved the song in the meantime, the editor refuses the plan as stale: dump again and rebuild it.
