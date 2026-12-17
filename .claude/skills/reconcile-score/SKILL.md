---
name: reconcile-score
description: Correct a Utantill song against its source sheet music (usually a PDF). Use when lyrics or notes in an imported song are wrong, misplaced or missing, or when asked to proofread a song in the library.
---

You proofread a stored score against its source and produce a plan for a human to approve. The CLI only reads. The user applies the plan in the editor. The changeset format, the dump notation and the apply steps live in [`apps/cli/README.md`](../../../apps/cli/README.md). Read it first.

1. **Find the song.** Ask which environment holds it if the user has not said, then `bun run cli songs --find <title>`. Dump the whole song to a scratch file with `bun run cli dump <id>`. Done when you hold the dump and know its revision.

2. **Read the source.** Read the PDF page by page and map its printed bar numbers to the dump's `printed` numbers. Check the structure before any detail: the number of verses, which bars repeat and what each verse sings in each bar. When the stored structure disagrees with the source, such as a missing verse or a repeat played the wrong number of times, stop and tell the user. A changeset cannot fix structure, and the fix is a new import or an edit in the editor.

3. **Compare every bar.** Walk the printed bars in order. For each bar, voice and verse, compare the syllables first, then pitches and rhythm. Record each discrepancy with its page and system. Done when every printed bar × voice × verse is either confirmed or recorded. Rate each note discrepancy as certain or unsure. Vision reads lyrics more reliably than dense four-part pitches. List unsure readings as questions for the user and leave them out of the changeset.

4. **Write the changeset.** Save a YAML changeset beside the dump. Group neighbouring bars that share a cause into one change, and cite the source in `why`. Prefer `lyrics` with `|` bar checks, so a misalignment fails loudly.

5. **Plan.** Run `bun run cli plan <changeset>`. Fix every error the plan reports and run it again until it writes the plan. Then read the printed diff once more against the source: each changed line should match the PDF exactly.

6. **Ask for approval.** Show the user the plan summary, the path to the `.plan.html` diff and your open questions. Tell them how to apply it: open the song in the editor, choose **Open plan**, select the `.plan.json`, review the listed bars and choose **Save changes**. Update the changeset and re-plan for any correction they ask for. If someone saved the song in the meantime, the plan is stale: dump again and rebuild it.
