import { randomUUID } from "node:crypto";
import { ApiError } from "../middleware/errors.js";
import { normalizeAvatarImage, AVATAR_MAX_INPUT_BYTES } from "./avatarImage.js";
import { PROFILE_AVATAR_UPLOAD_TTL_MS } from "./profileAvatarUploadState.js";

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
  try {
    const object = await storage.readObject(upload.stagingKey, AVATAR_MAX_INPUT_BYTES);
    if (object.sizeBytes !== Number(upload.declaredSizeBytes)) throw new ApiError(400, "Avatar upload size does not match declaration");
    const normalized = await normalizeAvatarImage(object.body);
    await storage.putObject(upload.stagingKey, normalized, "image/webp");
    await storage.promoteObject(upload.stagingKey, upload.finalKey);
    const previous = await client.$transaction(async (tx) => {
      const existing = await tx.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
      await tx.userProfile.upsert({ where: { userId }, create: { userId, avatarKey: upload.finalKey }, update: { avatarKey: upload.finalKey } });
      await tx.profileAvatarUpload.update({ where: { id: upload.id }, data: { state: "COMPLETED", completedAt: now() } });
      return existing?.avatarKey ?? null;
    });
    if (previous && previous !== upload.finalKey) void storage.deleteObject(previous).catch(() => {});
    return resolveAvatarResult(upload.finalKey, storage);
  } catch (error) {
    await client.profileAvatarUpload.updateMany({ where: { id: upload.id, userId, state: "PROCESSING" }, data: { state: "FAILED", failureCode: error?.details?.code ?? (error?.status === 400 ? "INVALID_IMAGE" : "STORAGE_FAILURE") } }).catch(() => {});
    throw error;
  }
}

export async function deleteAvatar(userId, { client, storage }) {
  const profile = await client.userProfile.findUnique({ where: { userId }, select: { avatarKey: true } });
  if (!profile?.avatarKey) return;
  await client.userProfile.updateMany({ where: { userId, avatarKey: profile.avatarKey }, data: { avatarKey: null } });
  void storage.deleteObject(profile.avatarKey).catch(() => {});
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
function assertPendingAndLive(upload, now) {
  if (upload.state !== "PENDING") throw stateConflict(upload.state);
  if (upload.expiresAt <= now) throw new ApiError(409, "Avatar upload expired");
}
function stateConflict(state) { return new ApiError(409, state === "PROCESSING" ? "Avatar upload is already processing" : "Avatar upload cannot be completed"); }
async function resolveAvatarResult(key, storage) {
  if (storage.capabilities.signedRead) return { avatarUrl: (await storage.createPresignedRead(key)).url };
  return { avatarUrl: storage.capabilities.authenticatedRead ? "/api/profile/avatar-content" : null };
}
