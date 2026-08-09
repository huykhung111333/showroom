import prisma from "./prisma.js";
import { validateAsset } from "./assetService.js";
import { ApiError } from "../middleware/errors.js";
import { randomUUID } from "node:crypto";

export const ASSET_VALIDATION_BATCH_LIMIT = 50;
const PROCESSING_STALE_MS = 15 * 60 * 1000;

export async function advanceAssetValidationRun({
  runId = null,
  createdByUserId = null,
  client = prisma,
  validate = validateAsset,
  now = () => new Date(),
} = {}) {
  const run = runId
    ? await requireRun(client, runId)
    : await createRun(client, createdByUserId, now());
  if (run.status === "COMPLETED") return summarizeRun(client, run, [], []);

  const currentTime = now();
  await client.assetValidationResult.updateMany({
    where: {
      runId: run.id,
      status: "PROCESSING",
      startedAt: { lte: new Date(currentTime.getTime() - PROCESSING_STALE_MS) },
    },
    data: { status: "PENDING", claimToken: null, startedAt: null, errorCode: "STALE_CLAIM_REQUEUED" },
  });

  const pending = await client.assetValidationResult.findMany({
    where: { runId: run.id, status: "PENDING" },
    orderBy: { assetId: "asc" },
    take: ASSET_VALIDATION_BATCH_LIMIT,
  });
  const claimed = [];
  for (const item of pending) {
    const claimToken = randomUUID();
    const claim = await client.assetValidationResult.updateMany({
      where: { id: item.id, status: "PENDING" },
      data: { status: "PROCESSING", claimToken, startedAt: currentTime, errorCode: null },
    });
    if (claim.count === 1) claimed.push({ ...item, claimToken });
  }

  if (claimed.length > 0) {
    await client.assetValidationRun.updateMany({
      where: { id: run.id, status: "PENDING" },
      data: { status: "RUNNING", startedAt: currentTime },
    });
  }

  const batchResults = [];
  const validatedAssets = [];
  for (const item of claimed) {
    try {
      const asset = await validate(item.assetId, client);
      const finalized = await client.assetValidationResult.updateMany({
        where: { id: item.id, status: "PROCESSING", claimToken: item.claimToken },
        data: { status: "SUCCEEDED", claimToken: null, errorCode: null, completedAt: now() },
      });
      if (finalized.count !== 1) continue;
      validatedAssets.push(asset);
      batchResults.push({ assetId: item.assetId, status: "SUCCEEDED", errorCode: null });
    } catch (error) {
      const errorCode = validationErrorCode(error);
      const finalized = await client.assetValidationResult.updateMany({
        where: { id: item.id, status: "PROCESSING", claimToken: item.claimToken },
        data: { status: "FAILED", claimToken: null, errorCode, completedAt: now() },
      });
      if (finalized.count !== 1) continue;
      batchResults.push({ assetId: item.assetId, status: "FAILED", errorCode });
    }
  }

  const refreshed = await requireRun(client, run.id);
  return summarizeRun(client, refreshed, batchResults, validatedAssets, now());
}

async function createRun(client, createdByUserId, snapshotAt) {
  return client.$transaction(async (tx) => {
    const assets = await tx.asset.findMany({ select: { id: true }, orderBy: { id: "asc" } });
    const run = await tx.assetValidationRun.create({
      data: {
        total: assets.length,
        snapshotAt,
        createdByUserId,
        ...(assets.length === 0 ? { status: "COMPLETED", completedAt: snapshotAt } : {}),
      },
    });
    if (assets.length > 0) {
      await tx.assetValidationResult.createMany({
        data: assets.map((asset) => ({ runId: run.id, assetId: asset.id })),
      });
    }
    return run;
  });
}

async function requireRun(client, runId) {
  const run = await client.assetValidationRun.findUnique({ where: { id: runId } });
  if (!run) throw new ApiError(404, "Asset validation run not found");
  return run;
}

async function summarizeRun(client, run, batchResults, validatedAssets, completedAt = new Date()) {
  const grouped = await client.assetValidationResult.groupBy({
    by: ["status"],
    where: { runId: run.id },
    _count: { _all: true },
  });
  const counts = new Map(grouped.map((group) => [group.status, group._count._all]));
  const succeeded = counts.get("SUCCEEDED") ?? 0;
  const failed = counts.get("FAILED") ?? 0;
  const processing = counts.get("PROCESSING") ?? 0;
  const pending = counts.get("PENDING") ?? 0;
  const processed = succeeded + failed;
  const complete = pending === 0 && processing === 0;
  if (complete && run.status !== "COMPLETED") {
    run = await client.assetValidationRun.update({
      where: { id: run.id },
      data: { status: "COMPLETED", completedAt },
    });
  }
  return {
    runId: run.id,
    status: run.status,
    snapshotAt: run.snapshotAt,
    total: run.total,
    processed,
    succeeded,
    failed,
    remaining: pending + processing,
    complete,
    retryAfterMs: !complete && batchResults.length === 0 ? 1_000 : null,
    batchLimit: ASSET_VALIDATION_BATCH_LIMIT,
    batch: {
      processed: batchResults.length,
      succeeded: batchResults.filter((result) => result.status === "SUCCEEDED").length,
      failed: batchResults.filter((result) => result.status === "FAILED").length,
      results: batchResults,
    },
    validatedAssets,
  };
}

function validationErrorCode(error) {
  if (error?.status === 404) return "ASSET_NOT_FOUND";
  const code = error?.code;
  return typeof code === "string" && /^[A-Z0-9_:-]{1,80}$/.test(code)
    ? code
    : "ASSET_VALIDATION_FAILED";
}
