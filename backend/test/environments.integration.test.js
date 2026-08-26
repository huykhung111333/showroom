import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY = "test-admin-key";
process.env.STORAGE_PROVIDER = "local";
process.env.PUBLIC_STORAGE_BASE_URL = "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const PREFIX = `env-${randomUUID().slice(0, 8)}`;
const adminHeaders = { "Content-Type": "application/json", "x-admin-api-key": process.env.ADMIN_API_KEY };

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.environment.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.assetPreviewJob.deleteMany({ where: { sourceAsset: { key: { startsWith: `environments/${PREFIX}` } } } });
  await prisma.asset.deleteMany({ where: { key: { startsWith: `environments/${PREFIX}` } } });
  await prisma.asset.deleteMany({ where: { key: { startsWith: `public/previews/v2/${PREFIX}` } } });
  await shutdownServer(server);
});

test("admin environments are read from DB, not a hard-coded Studio map", async () => {
  const response = await request("/admin/environments");
  assert.equal(response.status, 200);
  assert.equal(response.body.data.some((environment) => environment.id === "studio"), false);
});

test("create, read, and replace HDR asset persist Environment records", async () => {
  const firstAsset = await createHdrAsset(`environments/${PREFIX}-first.hdr`);
  const secondAsset = await createHdrAsset(`environments/${PREFIX}-second.hdr`);

  const created = await request("/admin/environments", {
    method: "POST",
    body: JSON.stringify({
      id: `${PREFIX}-main`,
      name: "R2 synced HDR",
      hdrUrl: firstAsset.key,
      ambientIntensity: 0.7,
      directionalIntensity: 1.3,
      directionalPosition: [4, 6, 3],
      status: "DRAFT",
      isDefault: true,
    }),
  });

  assert.equal(created.status, 201);
  assert.equal(created.body.id, `${PREFIX}-main`);
  assert.equal(created.body.hdrUrl, firstAsset.key);
  assert.equal(created.body.hdrAssetId, firstAsset.id);
  assert.equal(created.body.status, "PUBLIC");
  assert.equal(created.body.hdrReady, true);
  assert.equal(created.body.hdrPublicUrl, `http://cdn.example/storage/${firstAsset.key}`);

  const read = await request(`/admin/environments/${PREFIX}-main`);
  assert.equal(read.status, 200);
  assert.equal(read.body.id, `${PREFIX}-main`);

  const replaced = await request(`/admin/environments/${PREFIX}-main/hdr-asset`, {
    method: "PATCH",
    body: JSON.stringify({ assetId: secondAsset.id }),
  });

  assert.equal(replaced.status, 200);
  assert.equal(replaced.body.hdrUrl, secondAsset.key);
  assert.equal(replaced.body.hdrAssetId, secondAsset.id);
  assert.deepEqual(replaced.body.previousAsset, { id: firstAsset.id, key: firstAsset.key });

  const stored = await prisma.environment.findUniqueOrThrow({ where: { id: `${PREFIX}-main` } });
  assert.equal(stored.hdrUrl, secondAsset.key);
  assert.equal(stored.hdrAssetId, secondAsset.id);
  assert.equal(stored.status, "PUBLIC");
});

test("default environment cannot be changed to a non-public status", async () => {
  const asset = await createHdrAsset(`environments/${PREFIX}-default-status.hdr`);
  await prisma.environment.updateMany({
    where: { isDefault: true },
    data: { isDefault: false },
  });
  await prisma.environment.create({
    data: {
      id: `${PREFIX}-default-status`,
      name: "Default status",
      hdrUrl: asset.key,
      hdrAssetId: asset.id,
      status: "PUBLIC",
      isDefault: true,
      directionalPosition: [4, 6, 3],
    },
  });

  const response = await request(`/admin/environments/${PREFIX}-default-status`, {
    method: "PATCH",
    body: JSON.stringify({ status: "ARCHIVED" }),
  });

  assert.equal(response.status, 400);
  assert.match(response.body.message, /Default environment must be PUBLIC/);

  const unset = await request(`/admin/environments/${PREFIX}-default-status`, {
    method: "PATCH",
    body: JSON.stringify({ isDefault: false }),
  });

  assert.equal(unset.status, 400);
  assert.match(unset.body.message, /cannot be unset directly/);

  const deleted = await request(`/admin/environments/${PREFIX}-default-status`, {
    method: "DELETE",
  });

  assert.equal(deleted.status, 400);
  assert.match(deleted.body.message, /Default environment cannot be deleted/);
});

test("admin environment list restores a missing default as PUBLIC", async () => {
  const asset = await createHdrAsset(`environments/${PREFIX}-restore-default.hdr`);
  await prisma.environment.create({
    data: {
      id: `${PREFIX}-restore-default`,
      name: "Restore default",
      hdrUrl: asset.key,
      hdrAssetId: asset.id,
      status: "PUBLIC",
      isDefault: false,
      directionalPosition: [4, 6, 3],
    },
  });
  await prisma.environment.updateMany({ data: { isDefault: false } });

  const response = await request("/admin/environments");

  assert.equal(response.status, 200);
  const defaults = await prisma.environment.findMany({
    where: { isDefault: true },
    select: { id: true, status: true },
  });
  assert.equal(defaults.length, 1);
  assert.equal(defaults[0].status, "PUBLIC");
});

test("non-default environment can be deleted", async () => {
  const asset = await createHdrAsset(`environments/${PREFIX}-delete.hdr`);
  await prisma.environment.create({
    data: {
      id: `${PREFIX}-delete`,
      name: "Delete candidate",
      hdrUrl: asset.key,
      hdrAssetId: asset.id,
      status: "DRAFT",
      isDefault: false,
      directionalPosition: [4, 6, 3],
    },
  });

  const response = await request(`/admin/environments/${PREFIX}-delete`, {
    method: "DELETE",
  });

  assert.equal(response.status, 204);
  const stored = await prisma.environment.findUnique({ where: { id: `${PREFIX}-delete` } });
  assert.equal(stored, null);
});

test("replace HDR asset rejects non-ready assets", async () => {
  const readyAsset = await createHdrAsset(`environments/${PREFIX}-ready.hdr`);
  const pendingAsset = await createHdrAsset(`environments/${PREFIX}-pending.hdr`, "PENDING");
  await prisma.environment.create({
    data: {
      id: `${PREFIX}-pending-check`,
      name: "Pending check",
      hdrUrl: readyAsset.key,
      hdrAssetId: readyAsset.id,
      directionalPosition: [4, 6, 3],
    },
  });

  const response = await request(`/admin/environments/${PREFIX}-pending-check/hdr-asset`, {
    method: "PATCH",
    body: JSON.stringify({ assetId: pendingAsset.id }),
  });

  assert.equal(response.status, 400);
  assert.match(response.body.message, /READY/);
});

test("environment exposes its generated HDR visual with provenance", async () => {
  const source = await createHdrAsset(`environments/${PREFIX}-visual.hdr`);
  const preview = await prisma.asset.create({
    data: { key: `public/previews/v2/${PREFIX}-visual.webp`, kind: "IMAGE", status: "READY" },
  });
  await prisma.assetPreviewJob.create({
    data: {
      sourceAssetId: source.id,
      sourceKind: "HDR",
      status: "READY",
      mode: "AUTO",
      generation: 1,
      sourceFingerprint: "b".repeat(64),
      rendererVersion: "preview-v2",
      outputImageAssetId: preview.id,
      completedAt: new Date(),
    },
  });
  await prisma.environment.create({
    data: {
      id: `${PREFIX}-visual`,
      name: "Generated HDR visual",
      hdrUrl: source.key,
      hdrAssetId: source.id,
      directionalPosition: [4, 6, 3],
    },
  });

  const response = await request(`/admin/environments/${PREFIX}-visual`);
  assert.equal(response.status, 200);
  assert.equal(response.body.visual.url, `http://cdn.example/storage/${preview.key}`);
  assert.equal(response.body.visual.origin, "ASSET_PREVIEW");
  assert.equal(response.body.visual.isAutoGenerated, true);
  assert.equal(response.body.hdrAsset.previewImage.publicUrl, `http://cdn.example/storage/${preview.key}`);
});

async function createHdrAsset(key, status = "READY") {
  return prisma.asset.create({
    data: {
      key,
      kind: "HDR",
      status,
      mimeType: "image/vnd.radiance",
      lastValidatedAt: status === "READY" ? new Date() : null,
    },
  });
}

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      ...adminHeaders,
      ...options.headers,
    },
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
}
