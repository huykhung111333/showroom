import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";

const [
  { default: prisma },
  { shutdownServer, startServer },
  { storageProvider },
  { MissingStorageObjectError },
  { runAssetUploadSessionSweep },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/storageProvider.js"),
  import("../src/lib/storageErrors.js"),
  import("../src/lib/assetUploadSessionSweeper.js"),
]);

const originalProvider = { ...storageProvider };
const objects = new Map();
const deleted = [];
let server;
let apiBaseUrl;

before(async () => {
  Object.assign(storageProvider, {
    name: "r2",
    capabilities: { directUpload: true },
    resolvePublicUrl: (key) => `https://assets.example/${key}`,
    exists: async (key) => objects.has(key),
    inspect: async (key) => {
      const object = objects.get(key);
      if (!object) throw new MissingStorageObjectError(key);
      return { key, extension: key.slice(key.lastIndexOf(".")), ...object };
    },
    readHeader: async (key) => objects.get(key)?.header ?? Buffer.alloc(0),
    hashObject: async (key) => {
      const object = objects.get(key);
      if (!object) throw new MissingStorageObjectError(key);
      const body = object.header ?? Buffer.alloc(0);
      return { sizeBytes: body.length, sha256: createHash("sha256").update(body).digest("hex") };
    },
    createPresignedUpload: async ({ key, contentType, expiresIn }) => ({
      url: `https://upload.invalid/${key}`,
      method: "PUT",
      headers: { "Content-Type": contentType, "If-None-Match": "*" },
      expiresIn,
    }),
    deleteObject: async (key) => {
      deleted.push(key);
      objects.delete(key);
    },
    deleteObjectIfMatch: async (key, identity) => {
      const object = objects.get(key);
      if (!object || object.etag !== identity.etag || object.sizeBytes !== identity.sizeBytes) {
        return { deleted: false };
      }
      deleted.push(key);
      objects.delete(key);
      return { deleted: true };
    },
    promoteObject: async (sourceKey, destinationKey, { deleteSource = true } = {}) => {
      const object = objects.get(sourceKey);
      if (!object) throw new MissingStorageObjectError(sourceKey);
      objects.set(destinationKey, object);
      if (deleteSource) objects.delete(sourceKey);
    },
  });
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.product.deleteMany({ where: { id: { startsWith: "upload-test-" } } });
  await prisma.asset.deleteMany({
    where: {
      OR: [
        { key: { startsWith: "products/upload-test-" } },
        { key: { startsWith: "images/upload-test-" } },
      ],
    },
  });
  Object.assign(storageProvider, originalProvider);
  await shutdownServer(server);
});

const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };

test("upload capabilities and mutations require auth", async () => {
  assert.equal((await request("/admin/uploads/capabilities")).response.status, 401);
  const result = await request("/admin/uploads/capabilities", { headers: adminHeaders });
  assert.equal(result.body.directUpload, true);
  assert.equal(result.body.provider, "r2");
});

test("upload sessions are idempotent and create an Asset only after validation", async () => {
  const idempotencyKey = randomUUID();
  const input = {
    idempotencyKey,
    key: uniqueKey(),
    kind: "MODEL",
    filename: "session-model.glb",
    name: "Session model",
    declaredSizeBytes: 12,
    declaredContentType: "model/gltf-binary",
  };
  const before = await prisma.asset.count();
  const [first, replay] = await Promise.all([
    request("/admin/uploads/sessions", { method: "POST", headers: adminHeaders, body: JSON.stringify(input) }),
    request("/admin/uploads/sessions", { method: "POST", headers: adminHeaders, body: JSON.stringify(input) }),
  ]);
  assert.ok([200, 201].includes(first.response.status), JSON.stringify(first.body));
  assert.ok([200, 201].includes(replay.response.status), JSON.stringify(replay.body));
  assert.equal(first.body.uploadId, replay.body.uploadId);
  assert.equal(first.body.asset, null);
  assert.equal(await prisma.asset.count(), before, "preparing a session must not manufacture a PENDING Asset");
  const capabilities = await prisma.assetUploadCapability.findMany({
    where: { sessionId: first.body.uploadId },
    orderBy: { generation: "asc" },
  });
  assert.deepEqual(capabilities.map((item) => item.generation), [1, 2]);
  assert.ok(capabilities.every((item) => item.issuedAt instanceof Date));
  const persistedSession = await prisma.assetUploadSession.findUniqueOrThrow({
    where: { id: first.body.uploadId },
  });
  assert.equal(persistedSession.capabilityGeneration, 2);
  assert.equal(
    persistedSession.capabilityExpiresAt.getTime(),
    Math.max(...capabilities.map((item) => item.expiresAt.getTime())),
    "session cleanup must wait for the maximum persisted capability expiry",
  );

  const conflict = await request("/admin/uploads/sessions", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ ...input, key: uniqueKey() }),
  });
  assert.equal(conflict.response.status, 409);

  const stagingKey = new URL(first.body.upload.url).pathname.slice(1);
  const tooEarly = await request(`/admin/uploads/sessions/${first.body.uploadId}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(tooEarly.response.status, 409);
  assert.equal(
    await prisma.assetUploadSession.findUnique({ where: { id: first.body.uploadId } }).then((row) => row.status),
    "UPLOADING",
    "a missing staging object must be immediately retryable",
  );
  objects.set(stagingKey, validObject());
  const completed = await request(`/admin/uploads/sessions/${first.body.uploadId}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(completed.response.status, 200, JSON.stringify(completed.body));
  assert.equal(completed.body.status, "COMPLETED");
  assert.equal(completed.body.asset.status, "READY");
  assert.equal(completed.body.asset.metadata.name, input.name);
  const storedAsset = await prisma.asset.findUniqueOrThrow({
    where: { id: completed.body.asset.id },
    select: { contentSha256: true },
  });
  assert.equal(
    storedAsset.contentSha256,
    createHash("sha256").update(validObject().header).digest("hex"),
    "upload sessions must persist the fingerprint required by Preview V2",
  );
  assert.equal(objects.has(stagingKey), true, "staging remains until upload capability drain and sweeper reconciliation");
  assert.equal(objects.has(completed.body.asset.key), true);

  const completedReplay = await request(`/admin/uploads/sessions/${first.body.uploadId}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(completedReplay.body.asset.id, completed.body.asset.id);
  assert.equal(await prisma.assetUploadSession.count({ where: { idempotencyKey } }), 1);

  await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: completed.body.asset.id } });
  await prisma.assetUploadSession.delete({ where: { id: first.body.uploadId } });
  await prisma.asset.delete({ where: { id: completed.body.asset.id } });
});

test("completion reconciles an identical final object after a prior promote but rejects a real collision", async () => {
  const promoteObject = storageProvider.promoteObject;
  storageProvider.promoteObject = async () => {
    const error = new Error("destination already exists");
    error.code = "STORAGE_OBJECT_ALREADY_EXISTS";
    throw error;
  };
  try {
    const recovered = await request("/admin/uploads/sessions", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        key: uniqueKey(),
        kind: "MODEL",
        filename: "recover-promote.glb",
        declaredSizeBytes: 12,
        declaredContentType: "model/gltf-binary",
      }),
    });
    const recoveredRow = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: recovered.body.uploadId } });
    const bytes = validObject();
    objects.set(recoveredRow.stagingKey, bytes);
    objects.set(recoveredRow.finalKey, { ...bytes });

    const completed = await request(`/admin/uploads/sessions/${recoveredRow.id}/complete`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(completed.response.status, 200, JSON.stringify(completed.body));
    assert.equal(completed.body.asset.key, recoveredRow.finalKey);
    await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: completed.body.asset.id } });
    await prisma.assetUploadSession.delete({ where: { id: recoveredRow.id } });
    await prisma.asset.delete({ where: { id: completed.body.asset.id } });
    objects.delete(recoveredRow.stagingKey);
    objects.delete(recoveredRow.finalKey);

    const collided = await request("/admin/uploads/sessions", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        key: uniqueKey(),
        kind: "MODEL",
        filename: "collision.glb",
        declaredSizeBytes: 12,
        declaredContentType: "model/gltf-binary",
      }),
    });
    const collidedRow = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: collided.body.uploadId } });
    objects.set(collidedRow.stagingKey, validObject());
    objects.set(collidedRow.finalKey, { ...validObject(), etag: "different-etag" });

    const rejected = await request(`/admin/uploads/sessions/${collidedRow.id}/complete`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(rejected.response.status, 500);
    assert.equal(await prisma.asset.count({ where: { key: collidedRow.finalKey } }), 0);
    const held = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: collidedRow.id } });
    assert.equal(held.cleanupHold, true);
    assert.equal(held.recoveryRequired, true);
    assert.equal(held.lastErrorCode, "STORAGE_OBJECT_ALREADY_EXISTS");
    await prisma.assetUploadSession.delete({ where: { id: collidedRow.id } });
    objects.delete(collidedRow.stagingKey);
    objects.delete(collidedRow.finalKey);
  } finally {
    storageProvider.promoteObject = promoteObject;
  }
});

test("completion never promotes staging bytes replaced after validation", async () => {
  const promoteObject = storageProvider.promoteObject;
  storageProvider.promoteObject = async (sourceKey, _destinationKey, { sourceIdentity } = {}) => {
    objects.set(sourceKey, { ...validObject(), etag: "replacement-etag" });
    assert.equal(sourceIdentity.etag, "validated-etag");
    const error = new Error("staging generation changed");
    error.code = "STORAGE_OBJECT_GENERATION_CHANGED";
    throw error;
  };
  try {
    const created = await request("/admin/uploads/sessions", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        key: uniqueKey(),
        kind: "MODEL",
        filename: "generation-race.glb",
        declaredSizeBytes: 12,
        declaredContentType: "model/gltf-binary",
      }),
    });
    const row = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: created.body.uploadId } });
    objects.set(row.stagingKey, { ...validObject(), etag: "validated-etag" });

    const rejected = await request(`/admin/uploads/sessions/${row.id}/complete`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(rejected.response.status, 500);
    assert.equal(objects.has(row.finalKey), false);
    assert.equal(await prisma.asset.count({ where: { key: row.finalKey } }), 0);
    const held = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(held.recoveryRequired, true);
    assert.equal(held.cleanupHold, true);
    assert.equal(held.lastErrorCode, "STORAGE_OBJECT_GENERATION_CHANGED");
    await prisma.assetUploadSession.delete({ where: { id: row.id } });
    objects.delete(row.stagingKey);
  } finally {
    storageProvider.promoteObject = promoteObject;
  }
});

test("cancelling an upload session leaves staging bytes for post-capability conditional cleanup and creates no Asset", async () => {
  const created = await request("/admin/uploads/sessions", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      key: uniqueKey(),
      kind: "MODEL",
      filename: "cancel-session.glb",
      declaredSizeBytes: 12,
      declaredContentType: "model/gltf-binary",
    }),
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const stagingKey = new URL(created.body.upload.url).pathname.slice(1);
  objects.set(stagingKey, validObject());

  const cancelled = await request(`/admin/uploads/sessions/${created.body.uploadId}/cancel`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(cancelled.body.status, "CANCELLED");
  assert.equal(cancelled.body.asset, null);
  assert.equal(objects.has(stagingKey), true, "cancel must not delete while an issued PUT can still recreate the key");
  assert.equal(await prisma.assetUploadSession.findUnique({ where: { id: created.body.uploadId } }).then((row) => row.assetId), null);

  await prisma.assetUploadSession.delete({ where: { id: created.body.uploadId } });
  objects.delete(stagingKey);
});

test("complete does not mark a session EXPIRED while its capability grace is active", async () => {
  const created = await request("/admin/uploads/sessions", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      key: uniqueKey(),
      kind: "MODEL",
      filename: "expiry-drain.glb",
      declaredSizeBytes: 12,
      declaredContentType: "model/gltf-binary",
    }),
  });
  const stagingKey = new URL(created.body.upload.url).pathname.slice(1);
  objects.set(stagingKey, validObject());
  await prisma.assetUploadSession.update({
    where: { id: created.body.uploadId },
    data: {
      expiresAt: new Date(Date.now() - 60_000),
      capabilityExpiresAt: new Date(Date.now() + 60_000),
    },
  });

  const completed = await request(`/admin/uploads/sessions/${created.body.uploadId}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(completed.response.status, 409);
  const row = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: created.body.uploadId } });
  assert.equal(row.status, "UPLOADING");
  assert.equal(objects.has(stagingKey), true);

  await prisma.assetUploadSession.delete({ where: { id: row.id } });
  objects.delete(stagingKey);
});

test("session validation failure retains staging for post-capability conditional cleanup", async () => {
  const created = await request("/admin/uploads/sessions", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      key: uniqueKey(),
      kind: "MODEL",
      filename: "invalid-session.glb",
      declaredSizeBytes: 12,
      declaredContentType: "model/gltf-binary",
    }),
  });
  const stagingKey = new URL(created.body.upload.url).pathname.slice(1);
  objects.set(stagingKey, { ...validObject(), header: Buffer.from("not-a-glb") });

  const completed = await request(`/admin/uploads/sessions/${created.body.uploadId}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(completed.response.status, 422);
  const row = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: created.body.uploadId } });
  assert.equal(row.status, "FAILED");
  assert.equal(objects.has(stagingKey), true);
  assert.equal(row.assetId, null);

  await prisma.assetUploadSession.delete({ where: { id: row.id } });
  objects.delete(stagingKey);
});

test("a transient presign failure is retryable with the same session and a new capability generation", async () => {
  const idempotencyKey = randomUUID();
  const input = {
    idempotencyKey,
    key: uniqueKey(),
    kind: "MODEL",
    filename: "retry-presign.glb",
    declaredSizeBytes: 12,
    declaredContentType: "model/gltf-binary",
  };
  const createPresignedUpload = storageProvider.createPresignedUpload;
  storageProvider.createPresignedUpload = async () => {
    const error = new Error("synthetic provider failure");
    error.code = "STORAGE_UNAVAILABLE";
    throw error;
  };
  try {
    const failed = await request("/admin/uploads/sessions", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify(input),
    });
    assert.equal(failed.response.status, 500);
  } finally {
    storageProvider.createPresignedUpload = createPresignedUpload;
  }

  const retried = await request("/admin/uploads/sessions", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify(input),
  });
  assert.ok([200, 201].includes(retried.response.status), JSON.stringify(retried.body));
  const row = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: retried.body.uploadId } });
  assert.equal(row.status, "UPLOADING");
  assert.equal(row.capabilityGeneration, 2);
  const capabilities = await prisma.assetUploadCapability.findMany({
    where: { sessionId: row.id },
    orderBy: { generation: "asc" },
  });
  assert.equal(capabilities[0].lastErrorCode, "STORAGE_UNAVAILABLE");
  assert.equal(capabilities[0].issuedAt, null);
  assert.ok(capabilities[1].issuedAt instanceof Date);

  await request(`/admin/uploads/sessions/${row.id}/cancel`, { method: "POST", headers: adminHeaders });
  await prisma.assetUploadSession.delete({ where: { id: row.id } });
});

test("a presign finishing after cancellation never returns an upload URL", async () => {
  const idempotencyKey = randomUUID();
  const createPresignedUpload = storageProvider.createPresignedUpload;
  let releasePresign;
  let presignStarted;
  const started = new Promise((resolve) => { presignStarted = resolve; });
  const gate = new Promise((resolve) => { releasePresign = resolve; });
  storageProvider.createPresignedUpload = async ({ key, contentType, expiresIn }) => {
    presignStarted();
    await gate;
    return {
      url: `https://upload.invalid/${key}`,
      method: "PUT",
      headers: { "Content-Type": contentType, "If-None-Match": "*" },
      expiresIn,
    };
  };
  try {
    const creating = request("/admin/uploads/sessions", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        idempotencyKey,
        key: uniqueKey(),
        kind: "MODEL",
        filename: "cancel-race.glb",
        declaredSizeBytes: 12,
        declaredContentType: "model/gltf-binary",
      }),
    });
    await started;
    const row = await prisma.assetUploadSession.findFirstOrThrow({ where: { idempotencyKey } });
    const cancelled = await request(`/admin/uploads/sessions/${row.id}/cancel`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(cancelled.body.status, "CANCELLED");
    releasePresign();
    const created = await creating;
    assert.equal(created.response.status, 409);
    assert.equal(created.body.upload, undefined);
    const capability = await prisma.assetUploadCapability.findFirstOrThrow({ where: { sessionId: row.id } });
    assert.ok(capability.issuedAt instanceof Date, "withheld signed capability still extends cleanup safety");
    await prisma.assetUploadSession.delete({ where: { id: row.id } });
  } finally {
    releasePresign?.();
    storageProvider.createPresignedUpload = createPresignedUpload;
  }
});

test("persisted capability validity starts after provider presigning finishes", async () => {
  const idempotencyKey = randomUUID();
  const createPresignedUpload = storageProvider.createPresignedUpload;
  let providerFinishedAt;
  storageProvider.createPresignedUpload = async (input) => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    providerFinishedAt = new Date();
    return createPresignedUpload(input);
  };
  try {
    const created = await request("/admin/uploads/sessions", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        idempotencyKey,
        key: uniqueKey(),
        kind: "MODEL",
        filename: "presign-latency.glb",
        declaredSizeBytes: 12,
        declaredContentType: "model/gltf-binary",
      }),
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.body));
    const capability = await prisma.assetUploadCapability.findFirstOrThrow({
      where: { sessionId: created.body.uploadId },
    });
    assert.ok(capability.issuedAt >= providerFinishedAt);
    assert.equal(
      capability.expiresAt.getTime() - capability.issuedAt.getTime(),
      created.body.upload.expiresIn * 1000,
    );
    await request(`/admin/uploads/sessions/${created.body.uploadId}/cancel`, {
      method: "POST",
      headers: adminHeaders,
    });
    await prisma.assetUploadSession.delete({ where: { id: created.body.uploadId } });
  } finally {
    storageProvider.createPresignedUpload = createPresignedUpload;
  }
});

test("a stale validator cannot overwrite a newer completed attempt", async () => {
  const created = await request("/admin/uploads/sessions", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      key: uniqueKey(),
      kind: "MODEL",
      filename: "stale-validator.glb",
      declaredSizeBytes: 12,
      declaredContentType: "model/gltf-binary",
    }),
  });
  const stagingKey = new URL(created.body.upload.url).pathname.slice(1);
  objects.set(stagingKey, validObject());
  const inspect = storageProvider.inspect;
  let firstInspection = true;
  let releaseFirst;
  let firstInspected;
  const inspected = new Promise((resolve) => { firstInspected = resolve; });
  const gate = new Promise((resolve) => { releaseFirst = resolve; });
  storageProvider.inspect = async (key) => {
    const details = await inspect(key);
    if (firstInspection) {
      firstInspection = false;
      firstInspected();
      await gate;
    }
    return details;
  };
  try {
    const staleCompletion = request(`/admin/uploads/sessions/${created.body.uploadId}/complete`, {
      method: "POST",
      headers: adminHeaders,
    });
    await inspected;
    await prisma.assetUploadSession.update({
      where: { id: created.body.uploadId },
      data: { startedValidatingAt: new Date(Date.now() - 16 * 60_000) },
    });
    const freshCompletion = await request(`/admin/uploads/sessions/${created.body.uploadId}/complete`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(freshCompletion.response.status, 200, JSON.stringify(freshCompletion.body));
    releaseFirst();
    const staleResult = await staleCompletion;
    assert.equal(staleResult.response.status, 409);
    const row = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: created.body.uploadId } });
    assert.equal(row.status, "COMPLETED");
    assert.equal(row.assetId, freshCompletion.body.asset.id);

    await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: row.assetId } });
    await prisma.assetUploadSession.delete({ where: { id: row.id } });
    await prisma.asset.delete({ where: { id: row.assetId } });
  } finally {
    releaseFirst?.();
    storageProvider.inspect = inspect;
  }
});

test("completed sessions remove a late staging PUT only after capability drain", async () => {
  const created = await request("/admin/uploads/sessions", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      key: uniqueKey(),
      kind: "MODEL",
      filename: "late-put-after-complete.glb",
      declaredSizeBytes: 12,
      declaredContentType: "model/gltf-binary",
    }),
  });
  const stagingKey = new URL(created.body.upload.url).pathname.slice(1);
  objects.set(stagingKey, validObject());
  const completed = await request(`/admin/uploads/sessions/${created.body.uploadId}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(completed.response.status, 200, JSON.stringify(completed.body));
  objects.set(stagingKey, validObject());
  await prisma.assetUploadSession.update({
    where: { id: created.body.uploadId },
    data: {
      expiresAt: new Date(Date.now() - 60 * 60_000),
      capabilityExpiresAt: new Date(Date.now() - 60 * 60_000),
    },
  });

  await runAssetUploadSessionSweep({
    client: prisma,
    storage: storageProvider,
    now: new Date(),
    dryRun: false,
  });
  const row = await prisma.assetUploadSession.findUniqueOrThrow({ where: { id: created.body.uploadId } });
  assert.equal(row.status, "COMPLETED");
  assert.equal(row.assetId, completed.body.asset.id);
  assert.equal(objects.has(stagingKey), false);
  assert.ok(row.stagingAbsentAt instanceof Date);

  await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: row.assetId } });
  await prisma.assetUploadSession.delete({ where: { id: row.id } });
  await prisma.asset.delete({ where: { id: row.assetId } });
});

test("create validates unsafe keys, kind/extension, size, and auto-uniquifies the key", async () => {
  let result = await create({ key: "../unsafe.glb" });
  assert.equal(result.response.status, 400);
  result = await create({ key: "products/unsafe//model.glb" });
  assert.equal(result.response.status, 400);
  result = await create({ key: "products/.unsafe/model.glb" });
  assert.equal(result.response.status, 400);
  result = await create({ key: uniqueKey(".hdr"), kind: "MODEL", filename: "model.hdr", declaredContentType: "image/vnd.radiance" });
  assert.equal(result.response.status, 400);
  result = await create({ declaredSizeBytes: 104857601 });
  assert.equal(result.response.status, 413);
  result = await create({
    key: `images/upload-test-${randomUUID()}.webp`,
    kind: "IMAGE",
    filename: "catalog.webp",
    declaredContentType: "image/webp",
  });
  assert.equal(result.response.status, 201);
  assert.ok(result.body.asset.key.startsWith("images/upload-test-"));

  // Key is auto-uniquified: two uploads with the same input key get different stored keys
  const baseKey = uniqueKey();
  const [first, second] = await Promise.all([create({ key: baseKey }), create({ key: baseKey })]);
  assert.equal(first.response.status, 201);
  assert.equal(second.response.status, 201);
  assert.notEqual(first.body.asset.key, second.body.asset.key, "each upload must get a unique key");
  assert.notEqual(first.body.asset.key, baseKey, "stored key must differ from the requested key");
  assert.ok(first.body.asset.key.endsWith(".glb"), "extension must be preserved");
  assert.equal(first.body.asset.status, "PENDING");
  assert.equal(first.body.upload.headers["If-None-Match"], "*");
});

test("complete uses actual metadata, is idempotent, and invalid objects are removed", async () => {
  const readyCreate = await create();
  objects.set(uploadKey(readyCreate), validObject());
  let result = await request(`/admin/uploads/${readyCreate.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.body.status, "READY", JSON.stringify(result.body));
  assert.equal(result.body.previewStatus, "PENDING");
  assert.ok(result.body.previewJobId);
  assert.equal(result.body.sizeBytes, 12);
  const repeated = await request(`/admin/uploads/${readyCreate.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(repeated.body.status, "READY");

  const invalidCreate = await create();
  objects.set(uploadKey(invalidCreate), { ...validObject(), header: Buffer.from("invalid") });
  result = await request(`/admin/uploads/${invalidCreate.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.body.status, "INVALID");
  assert.equal(result.body.previewStatus, null);
  assert.equal(objects.has(uploadKey(invalidCreate)), false);
  assert.ok(deleted.includes(uploadKey(invalidCreate)));

  const missingCreate = await create();
  result = await request(`/admin/uploads/${missingCreate.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.body.status, "MISSING");
  assert.equal(result.body.previewStatus, null);
});

test("complete returns advisory duplicateCandidates and stays idempotent (real JSON-path query)", async () => {
  const etag = `dup-${randomUUID()}`;

  // First upload of this content: no prior candidates.
  const first = await create();
  objects.set(uploadKey(first), { ...validObject(), etag });
  const firstDone = await request(`/admin/uploads/${first.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(firstDone.body.status, "READY");
  assert.ok(Array.isArray(firstDone.body.duplicateCandidates), "field is always present");
  assert.deepEqual(firstDone.body.duplicateCandidates, [], "the first upload has no duplicates");
  // Additive field only — the existing asset shape is unchanged.
  assert.ok(firstDone.body.id && firstDone.body.key && firstDone.body.status);

  // Second upload of identical content (same etag+size+kind, same null org):
  // the first asset surfaces as a candidate.
  const second = await create();
  objects.set(uploadKey(second), { ...validObject(), etag });
  const secondDone = await request(`/admin/uploads/${second.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(secondDone.body.status, "READY");
  assert.deepEqual(
    secondDone.body.duplicateCandidates.map((c) => c.id),
    [first.body.asset.id],
    "the pre-existing identical asset is flagged",
  );

  // Idempotency: completing the same asset again returns the same candidates.
  const secondAgain = await request(`/admin/uploads/${second.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.deepEqual(
    secondAgain.body.duplicateCandidates.map((c) => c.id),
    secondDone.body.duplicateCandidates.map((c) => c.id),
    "repeated complete must not change duplicateCandidates",
  );

  // An upload with no etag fingerprint carries an empty (never undefined) list.
  const noFingerprint = await create();
  objects.set(uploadKey(noFingerprint), { ...validObject(), etag: null });
  const noFingerprintDone = await request(`/admin/uploads/${noFingerprint.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(noFingerprintDone.body.status, "READY");
  assert.deepEqual(noFingerprintDone.body.duplicateCandidates, []);
});

test("cancel is idempotent, preserves the record, blocks references, and retry reuses the asset", async () => {
  const created = await create();
  objects.set(uploadKey(created), validObject());
  let result = await request(`/admin/uploads/${created.body.asset.id}/cancel`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.body.status, "MISSING");
  assert.equal(result.body.metadata.upload.state, "CANCELLED");
  result = await request(`/admin/uploads/${created.body.asset.id}/cancel`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.body.metadata.upload.state, "CANCELLED");

  const retried = await create({ assetId: created.body.asset.id, key: created.body.asset.key });
  assert.equal(retried.response.status, 201);
  assert.equal(retried.body.asset.id, created.body.asset.id);
  assert.equal(retried.body.asset.status, "PENDING");

  const productId = `upload-test-${randomUUID()}`;
  await prisma.product.create({
    data: {
      id: productId,
      name: "Referenced upload",
      modelUrl: created.body.asset.key,
      modelAssetId: created.body.asset.id,
    },
  });
  result = await request(`/admin/uploads/${created.body.asset.id}/cancel`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(result.response.status, 409);
  await prisma.product.delete({ where: { id: productId } });
});

test("complete and cancel cannot both claim the same pending upload", async () => {
  const created = await create();
  const stagedKey = uploadKey(created);
  objects.set(stagedKey, validObject());
  const originalInspect = storageProvider.inspect;
  let releaseInspection;
  const inspectionGate = new Promise((resolve) => {
    releaseInspection = resolve;
  });
  let signalInspection;
  const inspectionStarted = new Promise((resolve) => {
    signalInspection = resolve;
  });
  storageProvider.inspect = async (key) => {
    signalInspection();
    await inspectionGate;
    return originalInspect(key);
  };

  try {
    const completing = request(`/admin/uploads/${created.body.asset.id}/complete`, {
      method: "POST",
      headers: adminHeaders,
    });
    await inspectionStarted;
    const cancelled = await request(`/admin/uploads/${created.body.asset.id}/cancel`, {
      method: "POST",
      headers: adminHeaders,
    });
    assert.equal(cancelled.response.status, 409);
    releaseInspection();
    const completed = await completing;
    assert.equal(completed.body.status, "READY", JSON.stringify(completed.body));
  } finally {
    releaseInspection?.();
    storageProvider.inspect = originalInspect;
  }
});

test("deleting an unreferenced uploaded Asset is fail-closed until approved cleanup", async () => {
  const created = await create();
  objects.set(uploadKey(created), validObject());
  const completed = await request(`/admin/uploads/${created.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(completed.body.status, "READY");
  assert.equal(objects.has(completed.body.key), true);

  // Completing a MODEL queues a preview job, and the source relationship is
  // deliberately a deletion blocker. Remove that workflow reference so this
  // test continues to exercise the genuinely-unreferenced deletion path.
  await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: completed.body.id } });

  const removed = await request(`/admin/assets/${completed.body.id}`, {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal(removed.response.status, 503);
  assert.equal(removed.body.details?.code, "ASSET_DELETION_REQUIRES_APPROVED_CLEANUP");
  assert.equal(objects.has(completed.body.key), true);
  assert.ok(await prisma.asset.findUnique({ where: { id: completed.body.id } }));
});

test("upload workflow and asset deletion create audit events", async () => {
  const created = await create();
  const createEvent = await waitForAudit(created.response.headers.get("x-request-id"));
  assert.equal(createEvent.action, "upload.create");
  assert.equal(createEvent.targetId, created.body.asset.id);
  assert.equal(createEvent.success, true);

  objects.set(uploadKey(created), validObject());
  const completed = await request(`/admin/uploads/${created.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal((await waitForAudit(completed.response.headers.get("x-request-id"))).action, "upload.complete");

  const removed = await request(`/admin/assets/${created.body.asset.id}`, {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal((await waitForAudit(removed.response.headers.get("x-request-id"))).action, "asset.delete");

  const cancellable = await create();
  const cancelled = await request(`/admin/uploads/${cancellable.body.asset.id}/cancel`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal((await waitForAudit(cancelled.response.headers.get("x-request-id"))).action, "upload.cancel");
});

function uniqueKey(extension = ".glb") {
  return `products/upload-test-${randomUUID()}/models/model-v1${extension}`;
}

function validObject() {
  const header = Buffer.alloc(12);
  header.write("glTF", 0, "ascii");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12, 8);
  return {
    mimeType: "model/gltf-binary",
    sizeBytes: 12,
    etag: "etag",
    checksum: null,
    header,
  };
}

function uploadKey(result) {
  return result.body.asset.metadata.upload.uploadKey;
}

function create(overrides = {}) {
  const key = overrides.key ?? uniqueKey();
  return request("/admin/uploads", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      key,
      kind: "MODEL",
      filename: "model-v1.glb",
      declaredSizeBytes: 12,
      declaredContentType: "model/gltf-binary",
      ...overrides,
    }),
  });
}

async function waitForAudit(requestId) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const event = await prisma.auditEvent.findUnique({ where: { requestId } });
    if (event) return event;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Audit event not found for request ${requestId}`);
}

async function request(pathname, options = {}) {
  const response = await fetch(`${apiBaseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}
