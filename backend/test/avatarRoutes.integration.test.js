import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { completeAvatarUpload, deleteAvatar, initiateAvatarUpload, processProfileMediaCleanupBatch, queueExpiredAvatarUploads, storeLocalAvatarUpload } from "../src/lib/avatarService.js";
import { normalizeAvatarImage } from "../src/lib/avatarImage.js";

test("avatar lifecycle is owner-bound, idempotent, normalized, and independent from Asset", async () => {
  const objects = new Map(), uploads = new Map(), profiles = new Map(), cleanups = new Map(), putOptions = [];
  const storage = {
    capabilities: { profileMediaWrite: true, signedRead: false, authenticatedRead: true },
    async putObject(key, body, contentType, options) { putOptions.push({ key, options }); objects.set(key, { body, contentType }); },
    async readObject(key) { const value = objects.get(key); if (!value) throw new Error("missing"); return { ...value, sizeBytes: value.body.length }; },
    async inspect(key) { const value = objects.get(key); return { sizeBytes: value.body.length, mimeType: value.contentType, etag: `etag-${value.body.length}`, checksum: null }; },
    async promoteObject(source, target, { deleteSource = false } = {}) { objects.set(target, objects.get(source)); if (deleteSource) objects.delete(source); },
    async deleteObject(key) { objects.delete(key); },
  };
  const tx = {
    userProfile: {
      findUnique: async ({ where }) => profiles.get(where.userId) ?? null,
      upsert: async ({ where, create, update }) => { profiles.set(where.userId, profiles.has(where.userId) ? update : create); },
      updateMany: async ({ where, data }) => { const row = profiles.get(where.userId); if (row?.avatarKey !== where.avatarKey) return { count: 0 }; Object.assign(row, data); return { count: 1 }; },
    },
    profileAvatarUpload: {
      updateMany: async ({ where, data }) => {
        const row = uploads.get(where.id);
        if (!row || (where.state && row.state !== where.state) || (where.processingToken && row.processingToken !== where.processingToken)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    profileMediaCleanup: {
      upsert: async ({ where, create }) => cleanups.set(where.objectKey, cleanups.get(where.objectKey) ?? { id: randomUUID(), attempts: 0, ...create }),
      deleteMany: async ({ where }) => { for (const [key, value] of cleanups) if (value.id === where.id) cleanups.delete(key); },
    },
  };
  const client = {
    assetCleanupOperation: { findFirst: async () => null },
    profileAvatarUpload: {
      create: async ({ data }) => uploads.set(data.id, { ...data, state: "PENDING", completedAt: null }),
      findFirst: async ({ where }) => uploads.get(where.id)?.userId === where.userId ? uploads.get(where.id) : null,
      updateMany: async ({ where, data }) => { const row = uploads.get(where.id); if (!row || row.userId !== where.userId || (where.state && row.state !== where.state)) return { count: 0 }; Object.assign(row, data); return { count: 1 }; },
    },
    userProfile: {
      findUnique: async ({ where }) => profiles.get(where.userId) ?? null,
      updateMany: async ({ where, data }) => { const row = profiles.get(where.userId); if (row?.avatarKey === where.avatarKey) Object.assign(row, data); return { count: row ? 1 : 0 }; },
    },
    profileMediaCleanup: {
      findUnique: async ({ where }) => cleanups.get(where.objectKey) ?? null,
      deleteMany: async ({ where }) => { for (const [key, value] of cleanups) if (value.id === where.id) cleanups.delete(key); },
      updateMany: async () => ({ count: 1 }),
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
  assert.deepEqual(putOptions.find((item) => item.key === key)?.options, { ifNoneMatch: true });
  assert.deepEqual(objects.get(uploads.get(initiated.uploadId).stagingKey).body, input);
  assert.deepEqual(await completeAvatarUpload("owner-1", initiated.uploadId, { client, storage }), result);
  await deleteAvatar("owner-1", { client, storage });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(profiles.get("owner-1").avatarKey, null);
  assert.equal(cleanups.size, 0);
});

test("avatar presign persists capability expiry from signing completion", async () => {
  let current = new Date("2026-08-04T00:00:00.000Z");
  let row;
  const client = {
    assetCleanupOperation: { findFirst: async () => null },
    assetPresignLease: {
      create: async () => {},
      updateMany: async () => ({ count: 1 }),
    },
    $transaction: async (callback) => callback({
      $executeRaw: async () => {},
      assetCleanupOperation: client.assetCleanupOperation,
      assetPresignLease: client.assetPresignLease,
      profileAvatarUpload: client.profileAvatarUpload,
    }),
    profileAvatarUpload: {
      create: async ({ data }) => { row = { ...data, state: "PENDING", capabilityExpiresAt: null }; },
      updateMany: async ({ where, data }) => {
        if (row.id !== where.id || row.state !== where.state || row.capabilityExpiresAt !== where.capabilityExpiresAt) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
  };
  const storage = {
    capabilities: { profileMediaWrite: true, signedRead: true },
    async createPresignedUpload() {
      current = new Date("2026-08-04T00:00:10.000Z");
      return { url: "https://upload.example", headers: {}, expiresIn: 900 };
    },
  };
  const result = await initiateAvatarUpload("owner", { contentType: "image/png", sizeBytes: 10 }, {
    client,
    storage,
    now: () => current,
  });
  assert.equal(row.expiresAt.toISOString(), "2026-08-04T00:15:10.000Z");
  assert.equal(row.capabilityExpiresAt.toISOString(), "2026-08-04T00:15:10.000Z");
  assert.equal(result.expiresAt.toISOString(), row.capabilityExpiresAt.toISOString());
});

test("avatar completion reconciles a final write whose successful response was lost", async () => {
  const upload = {
    id: "upload-ambiguous",
    userId: "owner",
    state: "PENDING",
    stagingKey: "user-content/avatar-uploads/owner/upload/source",
    finalKey: "user-content/avatars/owner/final.webp",
    declaredSizeBytes: 0n,
    expiresAt: new Date("2026-08-03T23:59:55.000Z"),
    capabilityExpiresAt: new Date("2026-08-04T00:00:05.000Z"),
  };
  const profiles = new Map();
  const cleanups = new Map();
  const input = await sharp({ create: { width: 16, height: 16, channels: 4, background: "blue" } }).png().toBuffer();
  upload.declaredSizeBytes = BigInt(input.length);
  const objects = new Map([[upload.stagingKey, { body: input, contentType: "image/png" }]]);
  const tx = {
    userProfile: {
      findUnique: async () => null,
      upsert: async ({ where, create }) => profiles.set(where.userId, create),
    },
    profileAvatarUpload: {
      updateMany: async ({ where, data }) => {
        if ((where.state && upload.state !== where.state) || (where.processingToken && upload.processingToken !== where.processingToken)) return { count: 0 };
        Object.assign(upload, data);
        return { count: 1 };
      },
    },
    profileMediaCleanup: { upsert: async ({ where, create }) => cleanups.set(where.objectKey, create) },
  };
  const client = {
    profileAvatarUpload: {
      findFirst: async () => upload,
      updateMany: async ({ where, data }) => {
        if (where.state && upload.state !== where.state) return { count: 0 };
        Object.assign(upload, data);
        return { count: 1 };
      },
    },
    $transaction: async (callback) => callback(tx),
  };
  let firstFinalWrite = true;
  const storage = {
    capabilities: { authenticatedRead: true },
    async readObject(key) {
      const value = objects.get(key);
      if (!value) throw new Error("missing");
      return { ...value, sizeBytes: value.body.length };
    },
    async putObject(key, body, contentType) {
      objects.set(key, { body, contentType });
      if (firstFinalWrite) {
        firstFinalWrite = false;
        throw new Error("response lost after commit");
      }
    },
  };

  const result = await completeAvatarUpload("owner", upload.id, {
    client,
    storage,
    now: () => new Date("2026-08-04T00:00:00.000Z"),
  });
  assert.deepEqual(result, { avatarUrl: "/api/profile/avatar-content" });
  assert.equal(upload.state, "COMPLETED");
  assert.equal(profiles.get("owner").avatarKey, upload.finalKey);
  assert.equal(cleanups.size, 0);
});

test("avatar collision never activates or queues deletion even when existing bytes are identical", async () => {
  const input = await sharp({ create: { width: 16, height: 16, channels: 4, background: "green" } }).png().toBuffer();
  const upload = {
    id: "upload-collision",
    userId: "owner",
    state: "PENDING",
    processingToken: null,
    stagingKey: "user-content/avatar-uploads/owner/collision/source",
    finalKey: "user-content/avatars/owner/collision.webp",
    declaredSizeBytes: BigInt(input.length),
    expiresAt: new Date("2026-08-05T00:00:00.000Z"),
  };
  const existingFinal = await normalizeAvatarImage(input);
  const objects = new Map([
    [upload.stagingKey, { body: input, contentType: "image/png" }],
    [upload.finalKey, { body: existingFinal, contentType: "image/webp" }],
  ]);
  const cleanups = [];
  const client = {
    profileAvatarUpload: {
      findFirst: async () => upload,
      updateMany: async ({ where, data }) => {
        if ((where.state && upload.state !== where.state) || (where.processingToken && upload.processingToken !== where.processingToken)) return { count: 0 };
        Object.assign(upload, data);
        return { count: 1 };
      },
    },
    profileMediaCleanup: { upsert: async (args) => cleanups.push(args) },
  };
  const storage = {
    capabilities: { authenticatedRead: true },
    async readObject(key) {
      const value = objects.get(key);
      return { ...value, sizeBytes: value.body.length };
    },
    async putObject() {
      const error = new Error("collision");
      error.code = "STORAGE_OBJECT_ALREADY_EXISTS";
      throw error;
    },
  };

  await assert.rejects(
    () => completeAvatarUpload("owner", upload.id, {
      client,
      storage,
      now: () => new Date("2026-08-04T00:00:00.000Z"),
    }),
    (error) => error.code === "STORAGE_OBJECT_ALREADY_EXISTS",
  );
  assert.equal(cleanups.length, 0);
  assert.deepEqual(objects.get(upload.finalKey).body, existingFinal);
});

test("completion that loses its processing fence never activates and queues only its proven final", async () => {
  const input = await sharp({ create: { width: 16, height: 16, channels: 4, background: "yellow" } }).png().toBuffer();
  const upload = {
    id: "upload-fence-lost",
    userId: "owner",
    state: "PENDING",
    processingToken: null,
    stagingKey: "user-content/avatar-uploads/owner/fence/source",
    finalKey: "user-content/avatars/owner/fence.webp",
    declaredSizeBytes: BigInt(input.length),
    expiresAt: new Date("2026-08-05T00:00:00.000Z"),
  };
  const objects = new Map([[upload.stagingKey, { body: input, contentType: "image/png" }]]);
  let profileUpserts = 0;
  const cleanup = [];
  const client = {
    profileAvatarUpload: {
      findFirst: async () => upload,
      updateMany: async ({ where, data }) => {
        if ((where.state && upload.state !== where.state) || (where.processingToken && upload.processingToken !== where.processingToken)) return { count: 0 };
        Object.assign(upload, data);
        return { count: 1 };
      },
    },
    profileMediaCleanup: { upsert: async ({ create }) => cleanup.push(create) },
    $transaction: async (callback) => callback({
      profileAvatarUpload: { updateMany: async () => ({ count: 0 }) },
      userProfile: {
        findUnique: async () => null,
        upsert: async () => { profileUpserts += 1; },
      },
      profileMediaCleanup: { upsert: async ({ create }) => cleanup.push(create) },
    }),
  };
  const storage = {
    capabilities: { authenticatedRead: true },
    async readObject(key) {
      const value = objects.get(key);
      return { ...value, sizeBytes: value.body.length };
    },
    async putObject(key, body, contentType) { objects.set(key, { body, contentType }); },
  };
  await assert.rejects(
    () => completeAvatarUpload("owner", upload.id, {
      client,
      storage,
      now: () => new Date("2026-08-04T00:00:00.000Z"),
    }),
    (error) => error.status === 409,
  );
  assert.equal(profileUpserts, 0);
  assert.equal(cleanup.length, 1);
  assert.equal(cleanup[0].objectKey, upload.finalKey);
  assert.match(cleanup[0].expectedChecksum, /^sha256:[a-f0-9]{64}$/);
});

test("expired avatar queue drains completed staging and abandons crashed processing only after capability grace", async () => {
  const rows = [
    { id: "completed", state: "COMPLETED", stagingKey: "staging/completed", finalKey: "final/completed", expiresAt: new Date("2026-08-04T00:00:00Z"), capabilityExpiresAt: new Date("2026-08-04T00:00:00Z"), processingToken: null, finalChecksum: null },
    { id: "processing", state: "PROCESSING", stagingKey: "staging/processing", finalKey: "final/processing", expiresAt: new Date("2026-08-04T00:00:00Z"), capabilityExpiresAt: new Date("2026-08-04T00:00:00Z"), processingToken: "claim-1", finalChecksum: "sha256:expected" },
  ];
  const queued = new Map();
  const tx = {
    profileMediaCleanup: {
      upsert: async ({ where, create }) => queued.set(where.objectKey, create),
    },
    profileAvatarUpload: {
      updateMany: async ({ where, data }) => {
        const row = rows.find((item) => item.id === where.id && item.state === where.state);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
  };
  const client = {
    profileAvatarUpload: {
      findMany: async () => rows,
    },
    $transaction: async (callback) => callback(tx),
  };

  assert.equal(await queueExpiredAvatarUploads({
    client,
    now: () => new Date("2026-08-04T00:00:01Z"),
  }), 0);
  assert.equal(queued.size, 0);
  assert.equal(await queueExpiredAvatarUploads({
    client,
    now: () => new Date("2026-08-04T00:10:00Z"),
  }), 2);
  assert.equal(queued.get("staging/completed").reason, "STAGED_UPLOAD");
  assert.equal(queued.get("final/processing").reason, "ABANDONED_FINAL");
  assert.equal(rows[1].state, "FAILED");
});

test("avatar watchdog enqueues nothing when its processing CAS loses", async () => {
  let upserts = 0;
  const client = {
    profileAvatarUpload: {
      findMany: async () => [{
        id: "processing",
        state: "PROCESSING",
        stagingKey: "staging/key",
        finalKey: "final/key",
        processingToken: "stale-token",
        finalChecksum: "sha256:expected",
        expiresAt: new Date("2026-08-04T00:00:00Z"),
        capabilityExpiresAt: new Date("2026-08-04T00:00:00Z"),
      }],
    },
    $transaction: async (callback) => callback({
      profileAvatarUpload: { updateMany: async () => ({ count: 0 }) },
      profileMediaCleanup: { upsert: async () => { upserts += 1; } },
    }),
  };
  assert.equal(await queueExpiredAvatarUploads({
    client,
    now: () => new Date("2026-08-04T01:00:00Z"),
  }), 0);
  assert.equal(upserts, 0);
});

test("legacy processing rows are fenced to manual reconciliation without queuing an unproven final", async () => {
  const queued = [];
  const row = {
    id: "legacy-processing",
    state: "PROCESSING",
    stagingKey: "staging/legacy",
    finalKey: "final/legacy",
    processingToken: null,
    finalChecksum: null,
    expiresAt: new Date("2026-08-01T00:00:00Z"),
    capabilityExpiresAt: null,
    createdAt: new Date("2026-08-01T00:00:00Z"),
  };
  const client = {
    profileAvatarUpload: { findMany: async () => [row] },
    $transaction: async (callback) => callback({
      profileAvatarUpload: {
        updateMany: async ({ data }) => { Object.assign(row, data); return { count: 1 }; },
      },
      profileMediaCleanup: { upsert: async ({ create }) => queued.push(create) },
    }),
  };
  assert.equal(await queueExpiredAvatarUploads({
    client,
    now: () => new Date("2026-08-04T00:00:00Z"),
  }), 0);
  assert.equal(row.state, "FAILED");
  assert.equal(row.failureCode, "LEGACY_PROCESSING_REQUIRES_RECONCILIATION");
  assert.deepEqual(queued, []);
  assert.equal(await queueExpiredAvatarUploads({
    client,
    now: () => new Date("2026-08-05T00:00:00Z"),
  }), 0);
  assert.deepEqual(queued, []);
});

test("avatar sweep includes nullable failure codes while excluding the legacy recovery code", async () => {
  let where;
  const client = {
    profileAvatarUpload: {
      findMany: async (query) => { where = query.where; return []; },
    },
  };
  assert.equal(await queueExpiredAvatarUploads({ client }), 0);
  assert.deepEqual(where.OR[0].AND[1].OR, [
    { failureCode: null },
    { failureCode: { not: "LEGACY_PROCESSING_REQUIRES_RECONCILIATION" } },
  ]);
});

test("final cleanup refuses to delete an object still referenced by a profile", async () => {
  let deleted = false;
  const updates = [];
  const row = {
    id: "cleanup",
    objectKey: "user-content/avatars/owner/live.webp",
    reason: "ABANDONED_FINAL",
    expectedChecksum: "sha256:expected",
    attempts: 0,
  };
  const client = {
    profileMediaCleanup: {
      findMany: async () => [row],
      updateMany: async (args) => { updates.push(args); return { count: 1 }; },
    },
    userProfile: { findFirst: async () => ({ userId: "owner" }) },
  };
  const result = await processProfileMediaCleanupBatch({
    client,
    storage: { deleteObject: async () => { deleted = true; } },
    now: () => new Date("2026-08-04T01:00:00Z"),
  });
  assert.deepEqual(result, { attempted: 1, completed: 0, pending: 1 });
  assert.equal(deleted, false);
  assert.equal(updates[0].data.lastErrorCode, "STORAGE_OPERATION_FAILED");
});

test("final cleanup refuses checksum drift before delete", async () => {
  let deleted = false;
  const updates = [];
  const row = {
    id: "cleanup-drift",
    objectKey: "user-content/avatars/owner/drift.webp",
    reason: "ABANDONED_FINAL",
    expectedChecksum: `sha256:${"0".repeat(64)}`,
    attempts: 0,
  };
  const client = {
    profileMediaCleanup: {
      findMany: async () => [row],
      updateMany: async (args) => { updates.push(args); return { count: 1 }; },
    },
    userProfile: { findFirst: async () => null },
  };
  const result = await processProfileMediaCleanupBatch({
    client,
    storage: {
      readObject: async () => ({ body: Buffer.from("changed"), sizeBytes: 7 }),
      deleteObject: async () => { deleted = true; },
    },
  });
  assert.deepEqual(result, { attempted: 1, completed: 0, pending: 1 });
  assert.equal(deleted, false);
  assert.equal(updates[0].data.lastErrorCode, "STORAGE_OPERATION_FAILED");
});

test("cleanup failure preserves the activated avatar and stays retryable without exposing object keys", async () => {
  const cleanup = { id: "cleanup-correlation-id", objectKey: "user-content/avatars/owner/secret.webp", reason: "REPLACED_AVATAR", attempts: 0 };
  const updates = [];
  const client = {
    profileMediaCleanup: {
      findMany: async () => [cleanup],
      updateMany: async (args) => { updates.push(args); return { count: 1 }; },
      deleteMany: async () => ({ count: 0 }),
    },
    $transaction: async (callback) => callback({ profileMediaCleanup: client.profileMediaCleanup }),
  };
  const failed = await processProfileMediaCleanupBatch({
    client,
    storage: { deleteObject: async () => { const error = new Error("signed=https://secret.example"); error.code = "AccessDenied"; throw error; } },
    now: () => new Date("2026-07-16T00:00:00Z"),
  });
  assert.deepEqual(failed, { attempted: 1, completed: 0, pending: 1 });
  assert.equal(updates[0].where.id, cleanup.id);
  assert.equal(updates[0].data.lastErrorCode, "STORAGE_DELETE_FAILED");
  assert.ok(updates[0].data.nextAttemptAt > new Date("2026-07-16T00:00:00Z"));

  client.profileMediaCleanup.findMany = async () => [cleanup];
  client.profileMediaCleanup.deleteMany = async () => ({ count: 1 });
  const retried = await processProfileMediaCleanupBatch({ client, storage: { deleteObject: async () => {} } });
  assert.deepEqual(retried, { attempted: 1, completed: 1, pending: 0 });
});

test("expired and terminal uploads return conflict without restart", async () => {
  const row = { id: randomUUID(), userId: "owner", state: "PENDING", expiresAt: new Date(0), stagingKey: "x", finalKey: "y", declaredSizeBytes: 1n };
  const client = { profileAvatarUpload: { findFirst: async () => row, updateMany: async ({ data }) => { Object.assign(row, data); return { count: 1 }; } } };
  await assert.rejects(() => completeAvatarUpload("owner", row.id, { client, storage: { capabilities: {} } }), (error) => error.status === 409);
  assert.equal(row.state, "EXPIRED");
  await assert.rejects(() => completeAvatarUpload("owner", row.id, { client, storage: { capabilities: {} } }), (error) => error.status === 409);
});
