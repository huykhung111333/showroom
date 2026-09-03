import { randomUUID } from "node:crypto";
import { ApiError } from "../middleware/errors.js";

export const ASSET_WRITE_MAINTENANCE_LOCK_ID = 7_342_026_080_400_001n;
export const ASSET_PRESIGN_LEASE_GRACE_MS = 5 * 60 * 1000;
export const ASSET_PRESIGN_LEASE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const ASSET_PRELEASE_DEPLOYMENT_DRAIN_MS = 24 * 60 * 60 * 1000 + ASSET_PRESIGN_LEASE_GRACE_MS;
const MAINTENANCE_BLOCKING_STATUSES = ["RUNNING", "FAILED", "ROLLBACK_REQUIRED"];

export async function assertAssetPresignsAllowed(client) {
  if (typeof client?.assetCleanupOperation?.findFirst !== "function") {
    throw maintenanceUnavailable();
  }
  let active;
  try {
    active = await client.assetCleanupOperation.findFirst({
      where: { status: { in: MAINTENANCE_BLOCKING_STATUSES } },
      select: { manifestId: true },
    });
  } catch {
    throw maintenanceUnavailable();
  }
  if (active) {
    throw new ApiError(503, "Asset uploads are paused for maintenance", {
      code: "ASSET_MAINTENANCE_ACTIVE",
    });
  }
}

export async function withAssetPresignLease(client, {
  scope,
  maxTtlSeconds,
  now = () => new Date(),
}, callback) {
  if (typeof client?.$transaction !== "function" || typeof callback !== "function") {
    throw maintenanceUnavailable();
  }
  if (typeof scope !== "string" || !/^[A-Z][A-Z0-9_]{0,63}$/.test(scope)
    || !Number.isInteger(maxTtlSeconds) || maxTtlSeconds < 1 || maxTtlSeconds > 86_400) {
    throw maintenanceUnavailable();
  }
  const leaseId = randomUUID();
  const mayExpireAt = new Date(now().getTime() + maxTtlSeconds * 1000 + ASSET_PRESIGN_LEASE_GRACE_MS);
  try {
    await client.$transaction(async (tx) => {
      if (typeof tx?.$executeRaw !== "function") throw maintenanceUnavailable();
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ASSET_WRITE_MAINTENANCE_LOCK_ID})`;
      await assertAssetPresignsAllowed(tx);
      await tx.assetPresignLease.create({ data: { id: leaseId, scope, mayExpireAt } });
    }, { maxWait: 5_000, timeout: 10_000 });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw maintenanceUnavailable();
  }

  try {
    const result = await callback();
    const settledAt = now();
    const settled = await client.assetPresignLease.updateMany({
      where: { id: leaseId, outcome: "ACTIVE", settledAt: null },
      data: {
        outcome: "CAPABILITY_PERSISTED",
        settledAt,
        mayExpireAt: conservativeCapabilityDeadline(settledAt, maxTtlSeconds),
      },
    });
    if (settled.count !== 1) throw maintenanceUnavailable();
    return result;
  } catch (error) {
    const failedAt = now();
    await client.assetPresignLease.updateMany({
      where: { id: leaseId, outcome: "ACTIVE", settledAt: null },
      data: {
        outcome: "UNKNOWN",
        mayExpireAt: conservativeCapabilityDeadline(failedAt, maxTtlSeconds),
      },
    }).catch(() => {});
    throw error;
  }
}

export async function pruneExpiredAssetPresignLeases(client, {
  now = () => new Date(),
  retentionMs = ASSET_PRESIGN_LEASE_RETENTION_MS,
} = {}) {
  if (!Number.isInteger(retentionMs) || retentionMs < ASSET_PRESIGN_LEASE_GRACE_MS) {
    throw maintenanceUnavailable();
  }
  const cutoff = new Date(now().getTime() - retentionMs);
  return client.assetPresignLease.deleteMany({
    where: {
      outcome: "CAPABILITY_PERSISTED",
      settledAt: { not: null },
      mayExpireAt: { lte: cutoff },
    },
  });
}

export async function attestAssetPresignLeaseDeployment(client, {
  environment,
  databaseFingerprint,
  backendRevision,
  backendDeploymentEpoch,
  now = () => new Date(),
} = {}) {
  if (!["local", "staging", "production"].includes(environment)
    || !/^sha256:[a-f0-9]{64}$/.test(databaseFingerprint ?? "")
    || typeof backendRevision !== "string" || !/^[a-f0-9]{7,64}$/i.test(backendRevision)
    || !/^sha256:[a-f0-9]{64}$/.test(backendDeploymentEpoch ?? "")) {
    throw maintenanceUnavailable();
  }
  const attestedAt = now();
  const notBefore = new Date(attestedAt.getTime() + ASSET_PRELEASE_DEPLOYMENT_DRAIN_MS);
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ASSET_WRITE_MAINTENANCE_LOCK_ID})`;
    await assertAssetPresignsAllowed(tx);
    return tx.assetCleanupBarrier.upsert({
      where: { id: "pre-lease-capability-drain" },
      create: {
        id: "pre-lease-capability-drain",
        notBefore,
        reason: "Drain capabilities after the last pre-lease signer was removed",
        environment,
        databaseFingerprint,
        backendRevision,
        backendDeploymentEpoch,
        attestedAt,
      },
      update: {
        notBefore,
        reason: "Drain capabilities after the last pre-lease signer was removed",
        environment,
        databaseFingerprint,
        backendRevision,
        backendDeploymentEpoch,
        attestedAt,
      },
    });
  }, { maxWait: 5_000, timeout: 10_000 });
}

function conservativeCapabilityDeadline(base, maxTtlSeconds) {
  return new Date(base.getTime() + maxTtlSeconds * 1000 + ASSET_PRESIGN_LEASE_GRACE_MS);
}

function maintenanceUnavailable() {
  return new ApiError(503, "Asset upload maintenance state is unavailable", {
    code: "ASSET_MAINTENANCE_STATE_UNAVAILABLE",
  });
}
