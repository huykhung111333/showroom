import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, after, test } from "node:test";

import prisma from "../src/lib/prisma.js";
import {
  claimNextPreviewJob,
  markPreviewJobReady,
  markPreviewJobFailed,
} from "../src/lib/assetPreviewService.js";

// P3: a forced double-claim must prove claiming and output writes are
// idempotent — two workers (the GH Actions cron loop overlapping a run, or a
// future second consumer) racing for the same job must never both process
// it, and retrying a completion write after a crash must never corrupt state.
//
// claimNextPreviewJob claims the *oldest* PENDING job system-wide, not a
// job this file specifies — so any PENDING/PROCESSING row left over from
// another test file (run earlier in the same shared test DB, within the
// same `node --test` process) would race with the job each test below just
// created and steal the claim instead. Clear the queue once up front so
// these tests observe only the rows they create.
const createdAssetIds = [];
const createdJobIds = [];

before(async () => {
  await prisma.assetPreviewJob.deleteMany({ where: { status: { in: ["PENDING", "PROCESSING"] } } });
});

after(async () => {
  if (createdJobIds.length) await prisma.assetPreviewJob.deleteMany({ where: { id: { in: createdJobIds } } });
  if (createdAssetIds.length) await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
});

async function createPendingJob() {
  const sourceAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `models/preview-idempotency-${randomUUID()}.glb`, kind: "MODEL", status: "READY" },
  });
  createdAssetIds.push(sourceAsset.id);
  const job = await prisma.assetPreviewJob.create({
    data: { sourceAssetId: sourceAsset.id, sourceKind: "MODEL", status: "PENDING" },
  });
  createdJobIds.push(job.id);
  return { sourceAsset, job };
}

test("a forced double-claim only ever lets one caller win the same PENDING job", async () => {
  const { job } = await createPendingJob();

  const [first, second] = await Promise.all([claimNextPreviewJob(), claimNextPreviewJob()]);
  const winners = [first, second].filter(Boolean);
  // Both calls may race for the same single PENDING row (that's the point of
  // "forced double-claim"); at most one may ever come back non-null for it.
  const wonThisJob = winners.filter((claimed) => claimed.id === job.id);
  assert.ok(wonThisJob.length <= 1, "at most one concurrent claim may win the same job");

  const row = await prisma.assetPreviewJob.findUnique({ where: { id: job.id } });
  assert.equal(row.status, "PROCESSING");
  assert.equal(row.attemptCount, 1, "attemptCount must increment exactly once, not once per racing caller");
});

test("re-claiming an already-PROCESSING job is a no-op (claim is not re-entrant)", async () => {
  const { job } = await createPendingJob();
  const claimed = await claimNextPreviewJob();
  assert.equal(claimed.id, job.id);

  // Simulate a second worker's loop iteration finding the same row while it's
  // already being processed elsewhere — claimNextPreviewJob only looks at
  // PENDING rows, so the already-claimed job must not be claimable again.
  const secondAttempt = await prisma.assetPreviewJob.findFirst({ where: { id: job.id, status: "PENDING" } });
  assert.equal(secondAttempt, null);
});

test("marking a job ready twice (retried output write) is idempotent, not an error", async () => {
  const { job } = await createPendingJob();
  await claimNextPreviewJob();

  const outputAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `previews/preview-idempotency-${randomUUID()}.png`, kind: "IMAGE", status: "READY" },
  });
  createdAssetIds.push(outputAsset.id);

  const first = await markPreviewJobReady(job.id, outputAsset.id);
  const second = await markPreviewJobReady(job.id, outputAsset.id);

  assert.equal(first.status, "READY");
  assert.equal(second.status, "READY");
  assert.equal(first.outputImageAssetId, outputAsset.id);
  assert.equal(second.outputImageAssetId, outputAsset.id);
});

test("a late/duplicate failure report cannot clobber a job another attempt already completed", async () => {
  const { job } = await createPendingJob();
  await claimNextPreviewJob();

  const outputAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `previews/preview-idempotency-${randomUUID()}.png`, kind: "IMAGE", status: "READY" },
  });
  createdAssetIds.push(outputAsset.id);

  // Simulates: the watchdog reset this job to PENDING mid-render, a second
  // attempt claimed and completed it, and now the original (orphaned, still
  // running) attempt finally finishes and reports failure.
  await markPreviewJobReady(job.id, outputAsset.id);
  const afterLateFailure = await markPreviewJobFailed(job.id, new Error("late/duplicate failure report"));

  assert.equal(afterLateFailure.status, "READY", "the completed result must win over a late failure report");
  assert.equal(afterLateFailure.outputImageAssetId, outputAsset.id);
});
