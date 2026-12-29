import test from "node:test";
import assert from "node:assert/strict";
import { cleanupSourceArchivesOnStartup } from "../../apps/api/src/blob";
import { log } from "../../apps/api/src/log";

test("storage startup cleanup never rejects and reports failed deletions", async (t) => {
  const error = t.mock.method(log, "error", () => {});
  await cleanupSourceArchivesOnStartup({ cleanup: async () => ({ deleted: 1, failed: 0 }) });
  assert.equal(error.mock.callCount(), 0);
  await cleanupSourceArchivesOnStartup({ cleanup: async () => ({ deleted: 2, failed: 1 }) });
  assert.deepEqual(error.mock.calls[0].arguments, ["source.cleanup_failed", { deleted: 2, failed: 1 }]);
  const failure = new Error("Unavailable");
  await cleanupSourceArchivesOnStartup({
    cleanup: async () => {
      throw failure;
    },
  });
  assert.deepEqual(error.mock.calls[1].arguments, ["source.cleanup_failed", { err: failure }]);
});
