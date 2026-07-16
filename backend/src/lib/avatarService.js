import { randomUUID } from "node:crypto";
import { ApiError } from "../middleware/errors.js";
import { normalizeAvatarImage, AVATAR_MAX_INPUT_BYTES } from "./avatarImage.js";
import { PROFILE_AVATAR_UPLOAD_TTL_MS } from "./profileAvatarUploadState.js";
import { logger } from "./logger.js";

const CLEANUP_BATCH_LIMIT = 100;
const STAGED_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;

export async function initiateAvatarUpload(userId, input, { client, storage, now = () => new Date() }) {
  if (!storage.capabilities.profileMediaWrite) throw new ApiError(503, "Avatar uploads are unavailable");
  const id = randomUUID();
  const stagingKey = `user-content/avatar-uploads/${userId}/${id}/source`;
  const finalKey = `user-content/avatars/${userId}/${randomUUID()}.webp`;
  const expiresAt = new Date(now().getTime() + PROFILE_AVATAR_UPLOAD_TTL_MS);
  await client.profileAvatarUpload.create({ data: { id, userId, stagingKey, finalKey, contentType: input.contentType, declaredSizeBytes: BigInt(input.sizeBytes), expiresAt } });
  if (storage.capabilities.signedRead) {
    const signed = await storage.createPresignedUpload({ key: stagingKey, contentType: input.contentType, sizeBytes: input.sizeBytes, expiresIn: 900 });
    return { uploadId: id, uploadUrl: signed.url, headers: signed.headers ?? {}, expiresAt };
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
  if (upload.expiresAt <= now()) {
    await client.profileAvatarUpload.updateMany({ where: { id: upload.id, userId, state: "PENDING" }, data: { state: "EXPIRED" } });
    throw new ApiError(409, "Avatar upload expired");
  }
  if (upload.state !== "PENDING") throw stateConflict(upload.state);
  const claimed = await client.profileAvatarUpload.updateMany({ where: { id: upload.id, userId, state: "PENDING" }, data: { state: "PROCESSING", failureCode: null } });
  if (claimed.count !== 1) throw stateConflict("PROCESSING");
  let promoted = false;
  let activated = false;
  try {
    const object = await storage.readObject(upload.stagingKey, AVATAR_MAX_INPUT_BYTES);
    if (object.sizeBytes !== Number(upload.declaredSizeBytes)) throw new ApiError(400, "Avatar upload size does not match declaration");
    const normalized = await normalizeAvatarImage(object.body);
    await storage.putObject(upload.stagingKey, normalized, "image/webp");
    await storage.promoteObject(upload.stagingKey, upload.finalKey);
    promoted = true;
    const previous = await client.$transaction(async (tx) => {
      const existing = await tx.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
      await tx.userProfile.upsert({ where: { userId }, create: { userId, avatarKey: upload.finalKey }, update: { avatarKey: upload.finalKey } });
      await tx.profileAvatarUpload.update({ where: { id: upload.id }, data: { state: "COMPLETED", completedAt: now() } });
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
    if (promoted && !activated) {
      await enqueueCleanup(client, upload.finalKey, "FAILED_ACTIVATION").catch(() => {});
    }
    await client.profileAvatarUpload.updateMany({ where: { id: upload.id, userId, state: "PROCESSING" }, data: { state: "FAILED", failureCode: error?.details?.code ?? (error?.status === 400 ? "INVALID_IMAGE" : "STORAGE_FAILURE") } }).catch(() => {});
    throw error;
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

export async function queueExpiredAvatarUploads({ client, now = () => new Date() }) {
  const cutoff = new Date(now().getTime() - STAGED_CLEANUP_AGE_MS);
  const uploads = await client.profileAvatarUpload.findMany({
    where: { state: { in: ["PENDING", "EXPIRED", "FAILED"] }, createdAt: { lte: cutoff } },
    select: { id: true, stagingKey: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: CLEANUP_BATCH_LIMIT,
  });
  for (const upload of uploads) {
    await client.$transaction(async (tx) => {
      await enqueueCleanup(tx, upload.stagingKey, "STAGED_UPLOAD");
      await tx.profileAvatarUpload.updateMany({
        where: { id: upload.id, state: "PENDING" },
        data: { state: "EXPIRED" },
      });
    });
  }
  return uploads.length;
}

export async function processProfileMediaCleanupBatch({ client, storage, now = () => new Date(), limit = CLEANUP_BATCH_LIMIT }) {
  const boundedLimit = Math.max(1, Math.min(CLEANUP_BATCH_LIMIT, Number(limit) || CLEANUP_BATCH_LIMIT));
  const rows = await client.profileMediaCleanup.findMany({
    where: { nextAttemptAt: { lte: now() } },
    select: { id: true, objectKey: true, reason: true, attempts: true },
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
async function enqueueCleanup(client, objectKey, reason) {
  await client.profileMediaCleanup.upsert({
    where: { objectKey },
    create: { objectKey, reason },
    update: {},
  });
}
async function attemptCleanupByKey(objectKey, deps) {
  const row = await deps.client.profileMediaCleanup.findUnique({
    where: { objectKey },
    select: { id: true, objectKey: true, reason: true, attempts: true },
  });
  if (row) return attemptCleanupRow(row, deps);
  return true;
}
async function attemptCleanupRow(row, { client, storage, now = () => new Date() }) {
  try {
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
