# Utantill quality review

> These are suggestions from a review, not commitments. Weigh them against the roadmap and choir needs.

The review covered the web app, API, shared music and scoring code, tests, migration scripts and deployment configuration. Verification used a local disposable PostgreSQL schema and Chromium. Production logs, Hub configuration, database contents, physical audio devices and Safari were outside this review. The repository alone cannot establish whether a breach occurred.

## Release checklist

- Confirm the Hub UserInfo role claim with a real editor and singer. If the claim is absent, configure the optional verified address described in the README before deploying. Everyone signs in again after the upgrade.
- Apply the migration to the intended database before Vercel rollout. Verify the history index and check a singer’s report. Compose runs its migrate service before the app starts.
- Smoke-test Hub login and logout, a direct scoring link, an archive download and microphone recording on the deployed origin. Check platform upload limits against representative choir files.
- The GitHub workflow runs unit tests, build, PostgreSQL integration checks and dependency audit. Its first hosted run still needs verification.

## Remaining work in priority order

| Priority | Gap | Suggested acceptance check |
| --- | --- | --- |
| 1 | Unfinished takes live in memory. A close warning cannot recover crashes, device shutdown or background suspension. | Checkpoint audio and timing locally, then offer resume or discard after interruption. Test quota exhaustion and microphone removal on real devices. |
| 1 | A singer can remove local audio but cannot export or delete the corresponding server history. Rejected takes lack individual management. | Export a selected take, remove it with explicit confirmation, and verify that another singer’s data and unrelated recordings remain intact. Document retention and backup behavior. |
| 1 | Editor actions lack an audit trail, rollback and immediate role revocation. | Record editor, timestamp and revision for each change. Restore a previous score as a new revision. Verify revoked access before the current 12-hour session expires. |
| 1 | Guest access includes the entire published score library. Archive downloads are available to all signed-in singers. | Confirm repertoire rights and choir policy before adding restricted works. If needed, enforce per-score visibility across search, playback, links and source downloads. |
| 1 | No repository-level request throttling or operational alerting is configured. Backups and restore drills are undocumented. | Verify hosting controls, set import and scoring budgets, monitor failures without logging singer data, and test a restore into an isolated database. |
| 2 | Conflicts need manual reconciliation. A lost publication response can lead to duplicate new scores. | Compare changes by voice and measure, preserve the base version and use an idempotency key for new publications. |
| 2 | Library management lacks archive, restore, setlists and rehearsal assignments. | Prepare a concert program, share a specific part and passage, then retire the program without breaking existing take reviews. |
| 2 | All-time scoring recomputes history on each report. The API has time ranges but the UI always asks for all history. | Offer day, week and all-time views, paginate recordings separately and benchmark a full season of takes. Keep full-song deletion independent of the selected range. |
| 2 | Music editing has one lyric line per voice, simplified engraving and no export of edited MusicXML. | Round-trip a real choir score containing multiple verses, divisi, accidentals, tempo ramps and tuplets through a notation editor. |
| 2 | Browser checks are manual. The large editor, importer and audio engine combine multiple responsibilities. | Automate draft recovery, stale saves, account switching, keyboard and mobile flows. Extract editor state transitions and import stages behind those tests. |

These priorities favor protecting rehearsal work and singer privacy. Visibility, retention and assignment policies need choir decisions before implementation.
