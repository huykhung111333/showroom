import { randomUUID } from "node:crypto";
import { ApiError } from "../middleware/errors.js";

export const ASSET_WRITE_MAINTENANCE_LOCK_ID = 7_342_026_080_400_001n;
export const ASSET_PRESIGN_LEASE_GRACE_MS = 5 * 60 * 1000;

export async function assertAssetPresignsAllowed(client) {
  if (typeof client?.assetCleanupOperation?.findFirst !== "function") {
    throw maintenanceUnavailable();
  }
  let active;
  try {
    active = await client.assetCleanupOperation.findFirst({
      where: { status: "RUNNING" },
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
    const settled = await client.assetPresignLease.updateMany({
      where: { id: leaseId, outcome: "ACTIVE", settledAt: null },
      data: { outcome: "CAPABILITY_PERSISTED", settledAt: now() },
    });
    if (settled.count !== 1) throw maintenanceUnavailable();
    return result;
  } catch (error) {
    await client.assetPresignLease.updateMany({
      where: { id: leaseId, outcome: "ACTIVE", settledAt: null },
      data: { outcome: "UNKNOWN" },
    }).catch(() => {});
    throw error;
  }
}

function maintenanceUnavailable() {
  return new ApiError(503, "Asset upload maintenance state is unavailable", {
    code: "ASSET_MAINTENANCE_STATE_UNAVAILABLE",
  });
}
