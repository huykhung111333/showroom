import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "../middleware/errors.js";
import { normalizeAvatarImage, AVATAR_MAX_INPUT_BYTES } from "./avatarImage.js";
import { PROFILE_AVATAR_UPLOAD_TTL_MS } from "./profileAvatarUploadState.js";
import { logger } from "./logger.js";
import { StorageOperationError } from "./storageErrors.js";
import { UPLOAD_CAPABILITY_GRACE_MS } from "./assetUploadSessionSweeper.js";
import { withAssetPresignLease } from "./assetCleanupMaintenance.js";

const CLEANUP_BATCH_LIMIT = 100;
const STAGED_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;
const PROCESSING_STALE_MS = 30 * 60 * 1000;
const LEGACY_PROCESSING_FAILURE = "LEGACY_PROCESSING_REQUIRES_RECONCILIATION";

export async function initiateAvatarUpload(userId, input, { client, storage, now = () => new Date() }) {
  if (!storage.capabilities.profileMediaWrite) throw new ApiError(503, "Avatar uploads are unavailable");
  if (storage.capabilities.signedRead) {
    return withAssetPresignLease(client, {
      scope: "PROFILE_AVATAR_UPLOAD",
      maxTtlSeconds: 900,
      now,
    }, () => initiateAvatarUploadWithin(userId, input, {
      client,
      storage,
      now,
    }));
  }
  return initiateAvatarUploadWithin(userId, input, { client, storage, now });
}

async function initiateAvatarUploadWithin(userId, input, { client, storage, now }) {
  const id = randomUUID();
  const stagingKey = `user-content/avatar-uploads/${userId}/${id}/source`;
  const finalKey = `user-content/avatars/${userId}/${randomUUID()}.webp`;
  const expiresAt = new Date(now().getTime() + PROFILE_AVATAR_UPLOAD_TTL_MS);
  await client.profileAvatarUpload.create({ data: { id, userId, stagingKey, finalKey, contentType: input.contentType, declaredSizeBytes: BigInt(input.sizeBytes), expiresAt } });
  if (storage.capabilities.signedRead) {
    const signed = await storage.createPresignedUpload({ key: stagingKey, contentType: input.contentType, sizeBytes: input.sizeBytes, expiresIn: 900 });
    if (!Number.isInteger(signed.expiresIn) || signed.expiresIn < 1 || signed.expiresIn > 900) {
      throw new StorageOperationError("avatar upload capability expiry");
    }
    const capabilityExpiresAt = new Date(now().getTime() + signed.expiresIn * 1000);
    const persisted = await client.profileAvatarUpload.updateMany({
      where: { id, state: "PENDING", capabilityExpiresAt: null },
      data: { capabilityExpiresAt, expiresAt: capabilityExpiresAt },
    });
    if (persisted.count !== 1) throw new ApiError(409, "Avatar upload capability could not be persisted");
    return { uploadId: id, uploadUrl: signed.url, headers: signed.headers ?? {}, expiresAt: capabilityExpiresAt };
  }
  return { uploadId: id, uploadUrl: `/api/profile/avatar-uploads/${id}/content`, headers: { "Content-Type": input.contentType }, expiresAt };
}

export async function storeLocalAvatarUpload(userId, uploadId, body, deps) {
  const upload = await loadOwnedUpload(userId, uploadId, deps.client);
  assertPendingAndLive(upload, deps.now?.() ?? new Date());
  if (!Buffer.isBuffer(body) || body.length < 1 || body.length > AVATAR_MAX_INPUT_BYTES || body.length !== Number(upload.declaredSizeBytes)) {
    throw new ApiError(400, "Avatar upload size does not match declaration");
  }
  await deps.storage.putObject(upload.stagingKey, body, upload.contentType);
}

export async function completeAvatarUpload(userId, uploadId, { client, storage, now = () => new Date() }) {
  const upload = await loadOwnedUpload(userId, uploadId, client);
  if (upload.state === "COMPLETED") return resolveAvatarResult(upload.finalKey, storage);
  const completionExpiresAt = new Date(Math.max(
    new Date(upload.expiresAt).getTime(),
    upload.capabilityExpiresAt ? new Date(upload.capabilityExpiresAt).getTime() : Number.NEGATIVE_INFINITY,
  ));
  if (completionExpiresAt <= now()) {
    await client.profileAvatarUpload.updateMany({ where: { id: upload.id, userId, state: "PENDING" }, data: { state: "EXPIRED" } });
    throw new ApiError(409, "Avatar upload expired");
  }
  if (upload.state !== "PENDING") throw stateConflict(upload.state);
  const processingToken = randomUUID();
  const startedProcessingAt = now();
  const claimed = await client.profileAvatarUpload.updateMany({
    where: { id: upload.id, userId, state: "PENDING", processingToken: null },
    data: { state: "PROCESSING", processingToken, startedProcessingAt, failureCode: null },
  });
  if (claimed.count !== 1) throw stateConflict("PROCESSING");
  let finalOwned = false;
  let activated = false;
  let finalChecksum = null;
  try {
    const object = await storage.readObject(upload.stagingKey, AVATAR_MAX_INPUT_BYTES);
    if (object.sizeBytes !== Number(upload.declaredSizeBytes)) throw new ApiError(400, "Avatar upload size does not match declaration");
    const normalized = await normalizeAvatarImage(object.body);
    finalChecksum = sha256(normalized);
    const checksumPersisted = await client.profileAvatarUpload.updateMany({
      where: { id: upload.id, userId, state: "PROCESSING", processingToken },
      data: { finalChecksum },
    });
    if (checksumPersisted.count !== 1) throw stateConflict("PROCESSING");
    try {
      await storage.putObject(upload.finalKey, normalized, "image/webp", { ifNoneMatch: true });
      finalOwned = true;
    } catch (error) {
      if (error?.code === "STORAGE_OBJECT_ALREADY_EXISTS") throw error;
      if (!await finalAvatarMatches(storage, upload.finalKey, normalized)) throw error;
    }
    if (!await finalAvatarMatches(storage, upload.finalKey, normalized)) {
      throw new StorageOperationError("avatar promoted identity");
    }
    const previous = await client.$transaction(async (tx) => {
      const completed = await tx.profileAvatarUpload.updateMany({
        where: { id: upload.id, userId, state: "PROCESSING", processingToken },
        data: {
          state: "COMPLETED",
          completedAt: now(),
          processingToken: null,
          startedProcessingAt: null,
        },
      });
      if (completed.count !== 1) throw stateConflict("PROCESSING");
      const existing = await tx.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
      await tx.userProfile.upsert({ where: { userId }, create: { userId, avatarKey: upload.finalKey }, update: { avatarKey: upload.finalKey } });
      if (existing?.avatarKey && existing.avatarKey !== upload.finalKey) {
        await enqueueCleanup(tx, existing.avatarKey, "REPLACED_AVATAR");
      }
      return existing?.avatarKey ?? null;
    });
    activated = true;
    if (previous && previous !== upload.finalKey) {
      void attemptCleanupByKey(previous, { client, storage, now }).catch(() => {});
    }
    return resolveAvatarResult(upload.finalKey, storage);
  } catch (error) {
    if (finalOwned && !activated && finalChecksum) {
      await enqueueCleanup(client, upload.finalKey, "FAILED_ACTIVATION", finalChecksum).catch(() => {});
    }
    await client.profileAvatarUpload.updateMany({
      where: { id: upload.id, userId, state: "PROCESSING", processingToken },
      data: {
        state: "FAILED",
        processingToken: null,
        startedProcessingAt: null,
        failureCode: error?.details?.code ?? (error?.status === 400 ? "INVALID_IMAGE" : "STORAGE_FAILURE"),
      },
    }).catch(() => {});
    throw error;
  }
}

async function finalAvatarMatches(storage, finalKey, expected) {
  try {
    const actual = await storage.readObject(finalKey, AVATAR_MAX_INPUT_BYTES);
    return actual.sizeBytes === expected.length
      && Buffer.isBuffer(actual.body)
      && actual.body.equals(expected);
  } catch {
    return false;
  }
}

export async function deleteAvatar(userId, { client, storage }) {
  const profile = await client.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
  if (!profile?.avatarKey) return;
  await client.$transaction(async (tx) => {
    const cleared = await tx.userProfile.updateMany({ where: { userId, avatarKey: profile.avatarKey }, data: { avatarKey: null } });
    if (cleared.count) await enqueueCleanup(tx, profile.avatarKey, "DELETED_AVATAR");
  });
  void attemptCleanupByKey(profile.avatarKey, { client, storage }).catch(() => {});
}

// Used after a committed lifecycle transaction has queued an avatar cleanup.
// Storage deletion is intentionally outside that transaction and remains
// retryable through ProfileMediaCleanup if the provider is unavailable.
export async function attemptProfileMediaCleanupByKey(objectKey, { client, storage }) {
  return attemptCleanupByKey(objectKey, { client, storage });
}

export async function queueExpiredAvatarUploads({ client, now = () => new Date() }) {
  const currentTime = now();
  const cutoff = new Date(currentTime.getTime() - STAGED_CLEANUP_AGE_MS);
  const capabilityCutoff = new Date(currentTime.getTime() - UPLOAD_CAPABILITY_GRACE_MS);
  const processingCutoff = new Date(currentTime.getTime() - PROCESSING_STALE_MS);
  const uploads = await client.profileAvatarUpload.findMany({
    where: {
      OR: [
        { AND: [
          { state: { in: ["PENDING", "EXPIRED", "FAILED"] }, createdAt: { lte: cutoff } },
          { OR: [
            { failureCode: null },
            { failureCode: { not: LEGACY_PROCESSING_FAILURE } },
          ] },
        ] },
        { state: "COMPLETED", expiresAt: { lte: capabilityCutoff } },
        { state: "PROCESSING", startedProcessingAt: { lte: processingCutoff } },
        { state: "PROCESSING", processingToken: null, createdAt: { lte: cutoff } },
      ],
    },
    select: {
      id: true,
      state: true,
      stagingKey: true,
      finalKey: true,
      processingToken: true,
      finalChecksum: true,
      expiresAt: true,
      capabilityExpiresAt: true,
      createdAt: true,
      failureCode: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: CLEANUP_BATCH_LIMIT,
  });
  let queued = 0;
  for (const upload of uploads) {
    const cleanupDeadline = new Date(Math.max(
      new Date(upload.expiresAt).getTime(),
      upload.capabilityExpiresAt ? new Date(upload.capabilityExpiresAt).getTime() : Number.NEGATIVE_INFINITY,
    ) + UPLOAD_CAPABILITY_GRACE_MS);
    if (cleanupDeadline > currentTime) continue;
    await client.$transaction(async (tx) => {
      if (upload.state === "PROCESSING") {
        if (!upload.processingToken) {
          const legacyAbandoned = await tx.profileAvatarUpload.updateMany({
            where: { id: upload.id, state: "PROCESSING", processingToken: null },
            data: {
              state: "FAILED",
              failureCode: LEGACY_PROCESSING_FAILURE,
            },
          });
          if (legacyAbandoned.count !== 1) return;
          return;
        }
        const abandoned = await tx.profileAvatarUpload.updateMany({
          where: { id: upload.id, state: "PROCESSING", processingToken: upload.processingToken },
          data: {
            state: "FAILED",
            processingToken: null,
            startedProcessingAt: null,
            failureCode: "PROCESSING_ABANDONED",
          },
        });
        if (abandoned.count !== 1) return;
        await enqueueCleanup(tx, upload.stagingKey, "STAGED_UPLOAD");
        if (upload.finalChecksum) {
          await enqueueCleanup(tx, upload.finalKey, "ABANDONED_FINAL", upload.finalChecksum);
        }
        queued += 1;
      } else if (upload.state === "PENDING") {
        const expired = await tx.profileAvatarUpload.updateMany({
          where: { id: upload.id, state: "PENDING" },
          data: { state: "EXPIRED" },
        });
        if (expired.count !== 1) return;
        await enqueueCleanup(tx, upload.stagingKey, "STAGED_UPLOAD");
        queued += 1;
      } else {
        if (upload.failureCode === LEGACY_PROCESSING_FAILURE) return;
        await enqueueCleanup(tx, upload.stagingKey, "STAGED_UPLOAD");
        queued += 1;
      }
    });
  }
  return queued;
}

export async function processProfileMediaCleanupBatch({ client, storage, now = () => new Date(), limit = CLEANUP_BATCH_LIMIT }) {
  const boundedLimit = Math.max(1, Math.min(CLEANUP_BATCH_LIMIT, Number(limit) || CLEANUP_BATCH_LIMIT));
  const rows = await client.profileMediaCleanup.findMany({
    where: { nextAttemptAt: { lte: now() } },
    select: { id: true, objectKey: true, reason: true, expectedChecksum: true, attempts: true },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: boundedLimit,
  });
  let completed = 0;
  for (const row of rows) {
    if (await attemptCleanupRow(row, { client, storage, now })) completed += 1;
  }
  return { attempted: rows.length, completed, pending: rows.length - completed };
}

export async function readLocalAvatar(userId, { client, storage }) {
  if (!storage.capabilities.authenticatedRead) throw new ApiError(404, "Avatar not found");
  const profile = await client.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
  if (!profile?.avatarKey) throw new ApiError(404, "Avatar not found");
  return storage.readObject(profile.avatarKey, AVATAR_MAX_INPUT_BYTES);
}

async function loadOwnedUpload(userId, id, client) {
  const upload = await client.profileAvatarUpload.findFirst({ where: { id, userId } });
  if (!upload) throw new ApiError(404, "Avatar upload not found");
  return upload;
}
async function enqueueCleanup(client, objectKey, reason, expectedChecksum = null) {
  await client.profileMediaCleanup.upsert({
    where: { objectKey },
    create: { objectKey, reason, expectedChecksum },
    update: {},
  });
}
async function attemptCleanupByKey(objectKey, deps) {
  const row = await deps.client.profileMediaCleanup.findUnique({
    where: { objectKey },
    select: { id: true, objectKey: true, reason: true, expectedChecksum: true, attempts: true },
  });
  if (row) return attemptCleanupRow(row, deps);
  return true;
}
async function attemptCleanupRow(row, { client, storage, now = () => new Date() }) {
  try {
    if (["ABANDONED_FINAL", "FAILED_ACTIVATION"].includes(row.reason)) {
      if (!row.expectedChecksum) throw new StorageOperationError("profile media cleanup identity");
      const referenced = await client.userProfile.findFirst({
        where: { avatarKey: row.objectKey },
        select: { userId: true },
      });
      if (referenced) throw new StorageOperationError("profile media cleanup reference");
      let object;
      try {
        object = await storage.readObject(row.objectKey, AVATAR_MAX_INPUT_BYTES);
      } catch (error) {
        if (error?.code !== "STORAGE_OBJECT_MISSING") throw error;
      }
      if (object && sha256(object.body) !== row.expectedChecksum) {
        throw new StorageOperationError("profile media cleanup identity");
      }
    }
    await storage.deleteObject(row.objectKey);
    await client.$transaction(async (tx) => {
      if (row.reason === "STAGED_UPLOAD") {
        await tx.profileAvatarUpload.deleteMany({
          where: {
            stagingKey: row.objectKey,
            state: { in: ["EXPIRED", "FAILED"] },
          },
        });
      }
      await tx.profileMediaCleanup.deleteMany({ where: { id: row.id } });
    });
    logger.info({ cleanupId: row.id, reason: row.reason }, "Profile media cleanup completed");
    return true;
  } catch (error) {
    const attempts = row.attempts + 1;
    const errorCode = cleanupErrorCode(error);
    const backoffMinutes = Math.min(24 * 60, 2 ** Math.min(attempts, 10));
    await client.profileMediaCleanup.updateMany({
      where: { id: row.id },
      data: { attempts: { increment: 1 }, lastErrorCode: errorCode, nextAttemptAt: new Date(now().getTime() + backoffMinutes * 60_000) },
    });
    logger.warn({ cleanupId: row.id, reason: row.reason, errorCode }, "Profile media cleanup deferred");
    return false;
  }
}
function sha256(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
function cleanupErrorCode(error) {
  if (typeof error?.code === "string" && /^[A-Z0-9_]{1,40}$/.test(error.code)) return error.code;
  return "STORAGE_DELETE_FAILED";
}
function assertPendingAndLive(upload, now) {
  if (upload.state !== "PENDING") throw stateConflict(upload.state);
  if (upload.expiresAt <= now) throw new ApiError(409, "Avatar upload expired");
}
function stateConflict(state) { return new ApiError(409, state === "PROCESSING" ? "Avatar upload is already processing" : "Avatar upload cannot be completed"); }
async function resolveAvatarResult(key, storage) {
  if (storage.capabilities.signedRead) return { avatarUrl: (await storage.createPresignedRead(key)).url };
  return { avatarUrl: storage.capabilities.authenticatedRead ? "/api/profile/avatar-content" : null };
}
