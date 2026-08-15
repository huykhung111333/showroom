import assert from "node:assert/strict";
import { test } from "node:test";
import { backfillAssetDerivatives, parseBackfillOptions } from "../scripts/backfillAssetDerivatives.js";

test("backfill is dry-run by default and bounded", async () => {
  const options = parseBackfillOptions(["--limit=2"]);
  assert.equal(options.execute, false);
  const report = await backfillAssetDerivatives(options, {
    prisma: { asset: { findMany: async () => [{ id: "a" }, { id: "b" }] } },
  });
  assert.deepEqual(report, { mode: "dry-run", scanned: 2, hashed: 0, enqueuedJobs: 4, skipped: 0, errors: [] });
});

test("execute mode backfills authoritative hash before enqueue", async () => {
  let enqueuedAsset = null;
  const report = await backfillAssetDerivatives(parseBackfillOptions(["--execute", "--asset-id=a"]), {
    prisma: { asset: {
      findMany: async () => [{ id: "a", key: "models/a.glb", sizeBytes: 3n, contentSha256: null }],
      updateMany: async () => ({ count: 1 }),
    } },
    storage: { hashObject: async () => ({ sha256: "a".repeat(64) }) },
    enqueue: async ({ sourceAsset }) => { enqueuedAsset = sourceAsset; return [{}, {}]; },
  });
  assert.equal(enqueuedAsset.contentSha256, "a".repeat(64));
  assert.equal(report.hashed, 1);
  assert.equal(report.enqueuedJobs, 2);
});
