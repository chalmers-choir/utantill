import assert from "node:assert/strict";
import { memoryStorage } from "@chalmers-choir/storage";
import { sourceArchives } from "../src/blob";
import type { Database } from "../src/db/connection";
import { storageDiagnostics } from "../src/ops/diagnostics";

export async function checkOpsDiagnostics(db: Database) {
  const ids = Array.from({ length: 4 }, () => crypto.randomUUID());
  const [live, retired, due, deferred] = ids;
  const list = [
    { key: "files/" + live, size: 3, lastModified: "2026-01-01T00:00:00Z" },
    { key: "files/" + retired, size: 5, lastModified: "2026-01-01T00:00:00Z" },
    { key: "files/" + crypto.randomUUID(), size: 11, lastModified: "2026-01-01T00:00:00Z" },
    { key: "legacy/private.zip", size: 7, lastModified: "2026-01-01T00:00:00Z" },
  ];
  let scans = 0;
  const objects = {
    ...memoryStorage(),
    inventory: async () => {
      scans++;
      return { items: list };
    },
  };
  const archives = sourceArchives(db, objects);
  const before = await archives.diagnostics();
  const sql = db.$client;
  try {
    await sql`insert into storage_file(id,digest,delete_after,retry_after) values
      (${live}, repeat('a',64), null, null),
      (${retired}, repeat('a',64), now()+interval '1 day', null),
      (${due}, repeat('a',64), now()-interval '1 day', null),
      (${deferred}, repeat('a',64), now()-interval '1 day', now()+interval '1 hour')`;
    const diagnostics = storageDiagnostics(archives);
    const counts = await diagnostics.storage();
    assert.equal(counts.state, "ok");
    assert.equal(counts.values.liveCount, before.database.live + 1);
    assert.equal(counts.values.nonLiveCount, before.database.nonLive + 3);
    assert.equal(counts.values.awaitingEligibilityCount, before.database.awaitingEligibility + 1);
    assert.equal(counts.values.eligibleCount, before.database.eligible + 1);
    assert.equal(counts.values.retryDeferredCount, before.database.retryDeferred + 1);
    assert.equal(scans, 0);
    const inventory = await diagnostics.inventory();
    assert.equal(inventory.state, "ok");
    assert.deepEqual(inventory.values, {
      inventoryComplete: true,
      totalCount: 4,
      totalBytes: 26,
      observedCount: 4,
      observedBytes: 26,
      observedLiveCount: 1,
      observedLiveBytes: 3,
      observedNonLiveCount: 1,
      observedNonLiveBytes: 5,
      observedUnmatchedCount: 1,
      observedUnmatchedBytes: 11,
      observedUnmanagedCount: 1,
      observedUnmanagedBytes: 7,
    });
    assert.equal(scans, 1);
    assert.ok(!JSON.stringify(inventory).includes(live));
    assert.ok(!JSON.stringify(inventory).includes("legacy/private.zip"));
    assert.equal((await sql`select id from storage_file where id in ${sql(ids)}`).length, 4);
  } finally {
    await sql`delete from storage_file where id in ${sql(ids)}`;
  }
}
