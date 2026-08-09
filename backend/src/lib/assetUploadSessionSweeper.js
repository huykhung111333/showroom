import { randomUUID } from "node:crypto";
import { MissingStorageObjectError } from "./storageErrors.js";

export const UPLOAD_SESSION_SWEEP_LIMIT = 50;
export const UPLOAD_CAPABILITY_GRACE_MS = 5 * 60 * 1000;
export const UPLOAD_RESURRECTION_DELAY_MS = 15 * 60 * 1000;

const TERMINAL_CLEANUP_STATUSES = new Set(["EXPIRED", "CANCELLED", "FAILED"]);
const STAGING_CLEANUP_STATUSES = new Set([...TERMINAL_CLEANUP_STATUSES, "COMPLETED"]);

export function computeUploadSessionCleanupDeadline(session, graceMs = UPLOAD_CAPABILITY_GRACE_MS) {
  const sessionExpiry = new Date(session.expiresAt).getTime();
  const capabilityExpiry = session.capabilityExpiresAt
    ? new Date(session.capabilityExpiresAt).getTime()
    : Number.NEGATIVE_INFINITY;
  return new Date(Math.max(sessionExpiry, capabilityExpiry) + normalizeDuration(graceMs, "graceMs"));
}

export async function runAssetUploadSessionSweep({
  client,
  storage,
  now = new Date(),
  limit = UPLOAD_SESSION_SWEEP_LIMIT,
  dryRun = true,
  graceMs = UPLOAD_CAPABILITY_GRACE_MS,
  resurrectionDelayMs = UPLOAD_RESURRECTION_DELAY_MS,
}) {
  const boundedLimit = normalizeLimit(limit);
  const currentTime = new Date(now);
  const graceCutoff = new Date(currentTime.getTime() - normalizeDuration(graceMs, "graceMs"));
  const expiryCandidates = await client.assetUploadSession.findMany({
    where: {
      status: { in: ["PENDING", "UPLOADING"] },
      assetId: null,
      cleanupHold: false,
      recoveryRequired: false,
      expiresAt: { lte: graceCutoff },
      OR: [
        { capabilityExpiresAt: null },
        { capabilityExpiresAt: { lte: graceCutoff } },
      ],
    },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    take: boundedLimit,
  });

  const expiry = [];
  for (const session of expiryCandidates) {
    const deadline = computeUploadSessionCleanupDeadline(session, graceMs);
    if (deadline > currentTime) {
      expiry.push({ id: session.id, action: "waiting-capability-expiry", deadline });
      continue;
    }
    if (dryRun) {
      expiry.push({ id: session.id, action: "would-expire", deadline });
      continue;
    }
    const claimed = await client.assetUploadSession.updateMany({
      where: {
        id: session.id,
        updatedAt: session.updatedAt,
        status: { in: ["PENDING", "UPLOADING"] },
        assetId: null,
        cleanupHold: false,
        recoveryRequired: false,
      },
      data: {
        status: "EXPIRED",
        expiredAt: currentTime,
        lastErrorCode: "UPLOAD_SESSION_EXPIRED",
      },
    });
    expiry.push({ id: session.id, action: claimed.count === 1 ? "expired" : "stale-skip", deadline });
  }

  const remaining = boundedLimit - expiryCandidates.length;
  const terminalCandidates = remaining > 0 ? await client.assetUploadSession.findMany({
    where: {
      cleanupHold: false,
      recoveryRequired: false,
      cleanupClaimToken: null,
      resurrectionCheckedAt: null,
      expiresAt: { lte: graceCutoff },
      AND: [
        {
          OR: [
            { status: { in: [...TERMINAL_CLEANUP_STATUSES] }, assetId: null },
            { status: "COMPLETED", assetId: { not: null } },
          ],
        },
        {
          OR: [
            { capabilityExpiresAt: null },
            { capabilityExpiresAt: { lte: graceCutoff } },
          ],
        },
        {
          OR: [
            { stagingAbsentAt: null },
            {
              stagingAbsentAt: { not: null },
              resurrectionCheckDueAt: { lte: currentTime },
            },
          ],
        },
      ],
    },
    orderBy: [{ resurrectionCheckDueAt: "asc" }, { updatedAt: "asc" }, { id: "asc" }],
    take: remaining,
  }) : [];
  const reconciliation = [];
  for (const session of terminalCandidates) {
    reconciliation.push(await reconcileTerminalUploadSession(session, {
      client,
      storage,
      now: currentTime,
      dryRun,
      graceMs,
      resurrectionDelayMs,
    }));
  }

  return {
    dryRun,
    limit: boundedLimit,
    scanned: expiryCandidates.length + terminalCandidates.length,
    expiry,
    reconciliation,
  };
}

export async function reconcileTerminalUploadSession(session, {
  client,
  storage,
  now = new Date(),
  dryRun = true,
  graceMs = UPLOAD_CAPABILITY_GRACE_MS,
  resurrectionDelayMs = UPLOAD_RESURRECTION_DELAY_MS,
}) {
  const currentTime = new Date(now);
  if (!isStagingCleanupShape(session)) {
    return outcome(session, "skipped", "SESSION_NOT_ELIGIBLE_FOR_STAGING_CLEANUP");
  }
  if (session.cleanupHold || session.recoveryRequired) {
    return outcome(session, "skipped", session.cleanupHold ? "CLEANUP_HOLD" : "RECOVERY_REQUIRED");
  }
  const deadline = computeUploadSessionCleanupDeadline(session, graceMs);
  if (deadline > currentTime) return outcome(session, "waiting", "CAPABILITY_GRACE_ACTIVE", { deadline });

  const claimToken = dryRun ? null : randomUUID();
  if (!dryRun) {
    const claim = await client.assetUploadSession.updateMany({
      where: {
        id: session.id,
        updatedAt: session.updatedAt,
        cleanupHold: false,
        recoveryRequired: false,
        cleanupClaimToken: null,
        OR: [
          { status: { in: [...TERMINAL_CLEANUP_STATUSES] }, assetId: null },
          { status: "COMPLETED", assetId: { not: null } },
        ],
      },
      data: { cleanupClaimToken: claimToken, cleanupClaimedAt: currentTime },
    });
    if (claim.count !== 1) return outcome(session, "stale-skip", "CLEANUP_CLAIM_LOST");
  }

  let identity;
  try {
    identity = await storage.inspect(session.stagingKey);
  } catch (error) {
    if (!isMissingObject(error)) {
      if (!dryRun) await releaseCleanupClaim(client, session, claimToken);
      throw error;
    }
    return recordAbsent(session, { client, now: currentTime, dryRun, resurrectionDelayMs, claimToken });
  }

  if (session.stagingAbsentAt) {
    if (!dryRun) {
      await updateClaimedSession(client, session, claimToken, {
        recoveryRequired: true,
        lastErrorCode: "LATE_STAGING_OBJECT_RESURRECTED",
      });
    }
    return outcome(session, "recovery-required", "LATE_STAGING_OBJECT_RESURRECTED", {
      identity: safeIdentity(identity),
    });
  }

  if (typeof storage.deleteObjectIfMatch !== "function") {
    if (!dryRun) {
      await updateClaimedSession(client, session, claimToken, {
        lastErrorCode: "CONDITIONAL_DELETE_UNAVAILABLE",
      });
    }
    return outcome(session, "blocked", "CONDITIONAL_DELETE_UNAVAILABLE", {
      identity: safeIdentity(identity),
    });
  }
  const expectedIdentity = safeIdentity(identity);
  if (!expectedIdentity.etag && !expectedIdentity.versionId) {
    if (!dryRun) {
      await updateClaimedSession(client, session, claimToken, {
        lastErrorCode: "OBJECT_GENERATION_UNAVAILABLE",
      });
    }
    return outcome(session, "blocked", "OBJECT_GENERATION_UNAVAILABLE", { identity: expectedIdentity });
  }
  if (dryRun) return outcome(session, "would-delete", null, { identity: expectedIdentity });

  let deletion;
  try {
    deletion = await storage.deleteObjectIfMatch(session.stagingKey, expectedIdentity);
  } catch (error) {
    if (error?.code === "STORAGE_PRECONDITION_FAILED") {
      await updateClaimedSession(client, session, claimToken, {
        recoveryRequired: true,
        lastErrorCode: "STAGING_OBJECT_GENERATION_CHANGED",
      });
      return outcome(session, "recovery-required", "STAGING_OBJECT_GENERATION_CHANGED");
    }
    throw error;
  }
  if (deletion?.deleted !== true) {
    await updateClaimedSession(client, session, claimToken, {
      recoveryRequired: true,
      lastErrorCode: "STAGING_OBJECT_GENERATION_CHANGED",
    });
    return outcome(session, "recovery-required", "STAGING_OBJECT_GENERATION_CHANGED");
  }

  try {
    const after = await storage.inspect(session.stagingKey);
    await updateClaimedSession(client, session, claimToken, {
      recoveryRequired: true,
      lastErrorCode: "STAGING_OBJECT_PRESENT_AFTER_DELETE",
    });
    return outcome(session, "recovery-required", "STAGING_OBJECT_PRESENT_AFTER_DELETE", {
      identity: safeIdentity(after),
    });
  } catch (error) {
    if (!isMissingObject(error)) throw error;
  }

  const absentAt = currentTime;
  const resurrectionCheckDueAt = new Date(currentTime.getTime() + normalizeDuration(
    resurrectionDelayMs,
    "resurrectionDelayMs",
  ));
  await updateClaimedSession(client, session, claimToken, {
    stagingAbsentAt: absentAt,
    resurrectionCheckDueAt,
    resurrectionCheckedAt: null,
    lastErrorCode: null,
  });
  return outcome(session, "deleted", null, { identity: expectedIdentity, resurrectionCheckDueAt });
}

async function recordAbsent(session, { client, now, dryRun, resurrectionDelayMs, claimToken }) {
  if (!session.stagingAbsentAt) {
    const resurrectionCheckDueAt = new Date(now.getTime() + normalizeDuration(
      resurrectionDelayMs,
      "resurrectionDelayMs",
    ));
    if (!dryRun) {
      await updateClaimedSession(client, session, claimToken, {
        stagingAbsentAt: now,
        resurrectionCheckDueAt,
        resurrectionCheckedAt: null,
        lastErrorCode: null,
      });
    }
    return outcome(session, dryRun ? "would-record-absence" : "absence-recorded", null, {
      resurrectionCheckDueAt,
    });
  }
  if (!session.resurrectionCheckDueAt || new Date(session.resurrectionCheckDueAt) > now) {
    if (!dryRun) await releaseCleanupClaim(client, session, claimToken);
    return outcome(session, "waiting", "RESURRECTION_CHECK_NOT_DUE", {
      deadline: session.resurrectionCheckDueAt,
    });
  }
  if (!dryRun) {
    await updateClaimedSession(client, session, claimToken, {
      resurrectionCheckedAt: now,
      lastErrorCode: null,
    });
  }
  return outcome(session, dryRun ? "would-verify-absence" : "absence-verified");
}

async function updateClaimedSession(client, session, claimToken, data) {
  const result = await client.assetUploadSession.updateMany({
    where: { id: session.id, cleanupClaimToken: claimToken },
    data: { ...data, cleanupClaimToken: null, cleanupClaimedAt: null },
  });
  if (result.count !== 1) {
    const error = new Error("Upload-session cleanup state changed while storage reconciliation was active");
    error.code = "UPLOAD_SESSION_SWEEP_STATE_CONFLICT";
    throw error;
  }
}

async function releaseCleanupClaim(client, session, claimToken) {
  return updateClaimedSession(client, session, claimToken, {});
}

function safeIdentity(identity) {
  const result = {};
  if (typeof identity?.etag === "string" && identity.etag) result.etag = identity.etag;
  if (typeof identity?.versionId === "string" && identity.versionId) result.versionId = identity.versionId;
  if (Number.isSafeInteger(identity?.sizeBytes) && identity.sizeBytes >= 0) result.sizeBytes = identity.sizeBytes;
  return result;
}

function isMissingObject(error) {
  return error instanceof MissingStorageObjectError || error?.code === "STORAGE_OBJECT_MISSING";
}

function normalizeLimit(limit) {
  const parsed = Number(limit);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > UPLOAD_SESSION_SWEEP_LIMIT) {
    throw new TypeError(`limit must be an integer from 1 to ${UPLOAD_SESSION_SWEEP_LIMIT}`);
  }
  return parsed;
}

function isStagingCleanupShape(session) {
  if (!STAGING_CLEANUP_STATUSES.has(session.status)) return false;
  return session.status === "COMPLETED" ? Boolean(session.assetId) : !session.assetId;
}

function normalizeDuration(value, label) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new TypeError(`${label} must be a non-negative integer`);
  return parsed;
}

function outcome(session, action, reason = null, extra = {}) {
  return { id: session.id, action, reason, ...extra };
}
