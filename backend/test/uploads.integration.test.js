import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";

const [
  { default: prisma },
  { shutdownServer, startServer },
  { storageProvider },
  { MissingStorageObjectError },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/storageProvider.js"),
  import("../src/lib/storageErrors.js"),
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
    promoteObject: async (sourceKey, destinationKey) => {
      const object = objects.get(sourceKey);
      if (!object) throw new MissingStorageObjectError(sourceKey);
      objects.set(destinationKey, object);
      objects.delete(sourceKey);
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

test("deleting an unreferenced uploaded Asset removes its final object", async () => {
  const created = await create();
  objects.set(uploadKey(created), validObject());
  const completed = await request(`/admin/uploads/${created.body.asset.id}/complete`, {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(completed.body.status, "READY");
  assert.equal(objects.has(completed.body.key), true);

  const removed = await request(`/admin/assets/${completed.body.id}`, {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal(removed.response.status, 204);
  assert.equal(objects.has(completed.body.key), false);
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
