import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { completeAvatarUpload, deleteAvatar, initiateAvatarUpload, storeLocalAvatarUpload } from "../src/lib/avatarService.js";

test("avatar lifecycle is owner-bound, idempotent, normalized, and independent from Asset", async () => {
  const objects = new Map(), uploads = new Map(), profiles = new Map();
  const storage = {
    capabilities: { profileMediaWrite: true, signedRead: false, authenticatedRead: true },
    async putObject(key, body, contentType) { objects.set(key, { body, contentType }); },
    async readObject(key) { const value = objects.get(key); if (!value) throw new Error("missing"); return { ...value, sizeBytes: value.body.length }; },
    async promoteObject(source, target) { objects.set(target, objects.get(source)); objects.delete(source); },
    async deleteObject(key) { objects.delete(key); },
  };
  const tx = {
    userProfile: {
      findUnique: async ({ where }) => profiles.get(where.userId) ?? null,
      upsert: async ({ where, create, update }) => { profiles.set(where.userId, profiles.has(where.userId) ? update : create); },
    },
    profileAvatarUpload: { update: async ({ where, data }) => Object.assign(uploads.get(where.id), data) },
  };
  const client = {
    profileAvatarUpload: {
      create: async ({ data }) => uploads.set(data.id, { ...data, state: "PENDING", completedAt: null }),
      findFirst: async ({ where }) => uploads.get(where.id)?.userId === where.userId ? uploads.get(where.id) : null,
      updateMany: async ({ where, data }) => { const row = uploads.get(where.id); if (!row || row.userId !== where.userId || (where.state && row.state !== where.state)) return { count: 0 }; Object.assign(row, data); return { count: 1 }; },
    },
    userProfile: {
      findUnique: async ({ where }) => profiles.get(where.userId) ?? null,
      updateMany: async ({ where, data }) => { const row = profiles.get(where.userId); if (row?.avatarKey === where.avatarKey) Object.assign(row, data); return { count: row ? 1 : 0 }; },
    },
    $transaction: async (callback) => callback(tx),
    asset: { create: async () => { throw new Error("Asset must not be used"); } },
  };
  const input = await sharp({ create: { width: 800, height: 600, channels: 4, background: "red" } }).png().toBuffer();
  const initiated = await initiateAvatarUpload("owner-1", { contentType: "image/png", sizeBytes: input.length }, { client, storage });
  await assert.rejects(() => storeLocalAvatarUpload("other", initiated.uploadId, input, { client, storage }), (error) => error.status === 404);
  await storeLocalAvatarUpload("owner-1", initiated.uploadId, input, { client, storage });
  const result = await completeAvatarUpload("owner-1", initiated.uploadId, { client, storage });
  assert.equal(result.avatarUrl, "/api/profile/avatar-content");
  assert.equal(uploads.get(initiated.uploadId).state, "COMPLETED");
  const key = profiles.get("owner-1").avatarKey;
  assert.match(key, /^user-content\/avatars\/owner-1\/.+\.webp$/);
  assert.equal((await sharp(objects.get(key).body).metadata()).format, "webp");
  assert.deepEqual(await completeAvatarUpload("owner-1", initiated.uploadId, { client, storage }), result);
  await deleteAvatar("owner-1", { client, storage });
  assert.equal(profiles.get("owner-1").avatarKey, null);
});

test("expired and terminal uploads return conflict without restart", async () => {
  const row = { id: randomUUID(), userId: "owner", state: "PENDING", expiresAt: new Date(0), stagingKey: "x", finalKey: "y", declaredSizeBytes: 1n };
  const client = { profileAvatarUpload: { findFirst: async () => row, updateMany: async ({ data }) => { Object.assign(row, data); return { count: 1 }; } } };
  await assert.rejects(() => completeAvatarUpload("owner", row.id, { client, storage: { capabilities: {} } }), (error) => error.status === 409);
  assert.equal(row.state, "EXPIRED");
  await assert.rejects(() => completeAvatarUpload("owner", row.id, { client, storage: { capabilities: {} } }), (error) => error.status === 409);
});
