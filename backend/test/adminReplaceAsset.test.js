import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER ??= "local";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };
const PREFIX = `ra-${randomUUID().slice(0, 8)}`;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.product.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.environment.deleteMany({ where: { id: { startsWith: PREFIX } } });
  await prisma.asset.deleteMany({ where: { key: { startsWith: `assets/${PREFIX}` } } });
  await shutdownServer(server);
});

async function req(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  return { response, body };
}

function withAdmin(extra = {}) {
  return { ...adminHeaders, ...extra };
}

async function createAsset(key, kind, status = "READY") {
  return prisma.asset.create({
    data: {
      key,
      kind,
      status,
      mimeType: kind === "MODEL" ? "model/gltf-binary" : "image/vnd.radiance",
      lastValidatedAt: new Date(),
    },
  });
}

async function createProduct(id, assetId, modelUrl) {
  return prisma.product.create({
    data: {
      id,
      name: `Test product ${id}`,
      modelUrl,
      modelAssetId: assetId,
    },
  });
}

async function createEnvironment(id, assetId, hdrUrl) {
  return prisma.environment.create({
    data: {
      id,
      name: `Test env ${id}`,
      hdrUrl,
      hdrAssetId: assetId,
      ambientIntensity: 0.5,
      directionalIntensity: 1.0,
      directionalPosition: { x: 1, y: 1, z: 1 },
      isDefault: false,
    },
  });
}

// ── PATCH /api/admin/products/:id/model-asset ─────────────────────────────────

describe("PATCH /admin/products/:id/model-asset", () => {
  test("requires admin auth", async () => {
    const { response } = await req(`/admin/products/unknown/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: randomUUID() }),
    });
    assert.equal(response.status, 401);
  });

  test("returns 404 for unknown product", async () => {
    const asset = await createAsset(`assets/${PREFIX}/404-model.glb`, "MODEL");
    const { response } = await req(`/admin/products/${PREFIX}-no-such/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: asset.id }),
      headers: withAdmin(),
    });
    assert.equal(response.status, 404);
    await prisma.asset.delete({ where: { id: asset.id } });
  });

  test("returns 400 when assetId is missing", async () => {
    const product = await createProduct(`${PREFIX}-missing-id`, null, `assets/${PREFIX}/any.glb`);
    const { response } = await req(`/admin/products/${product.id}/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({}),
      headers: withAdmin(),
    });
    assert.equal(response.status, 400);
    await prisma.product.delete({ where: { id: product.id } });
  });

  test("returns 400 when asset does not exist", async () => {
    const product = await createProduct(`${PREFIX}-asset-not-found`, null, `assets/${PREFIX}/any.glb`);
    const { response } = await req(`/admin/products/${product.id}/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: randomUUID() }),
      headers: withAdmin(),
    });
    assert.equal(response.status, 400);
    await prisma.product.delete({ where: { id: product.id } });
  });

  test("returns 400 when asset is wrong kind (HDR instead of MODEL)", async () => {
    const hdrAsset = await createAsset(`assets/${PREFIX}/wrong-kind.hdr`, "HDR");
    const product = await createProduct(`${PREFIX}-wrong-kind`, null, `assets/${PREFIX}/any.glb`);
    const { response, body } = await req(`/admin/products/${product.id}/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: hdrAsset.id }),
      headers: withAdmin(),
    });
    assert.equal(response.status, 400);
    assert.match(body.message ?? "", /MODEL/i);
    await prisma.product.delete({ where: { id: product.id } });
    await prisma.asset.delete({ where: { id: hdrAsset.id } });
  });

  test("returns 400 when asset is not READY", async () => {
    const pendingAsset = await createAsset(`assets/${PREFIX}/pending-model.glb`, "MODEL", "PENDING");
    const product = await createProduct(`${PREFIX}-not-ready`, null, `assets/${PREFIX}/any.glb`);
    const { response, body } = await req(`/admin/products/${product.id}/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: pendingAsset.id }),
      headers: withAdmin(),
    });
    assert.equal(response.status, 400);
    assert.match(body.message ?? "", /READY/i);
    await prisma.product.delete({ where: { id: product.id } });
    await prisma.asset.delete({ where: { id: pendingAsset.id } });
  });

  test("atomically replaces model asset and returns previousAsset", async () => {
    const asset1 = await createAsset(`assets/${PREFIX}/model-v1.glb`, "MODEL");
    const asset2 = await createAsset(`assets/${PREFIX}/model-v2.glb`, "MODEL");
    const product = await createProduct(`${PREFIX}-replace-ok`, asset1.id, asset1.key);

    const { response, body } = await req(`/admin/products/${product.id}/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: asset2.id }),
      headers: withAdmin(),
    });

    assert.equal(response.status, 200);
    assert.equal(body.product.id, product.id);
    assert.equal(body.product.modelKey, asset2.key);
    assert.deepEqual(body.previousAsset, { id: asset1.id, key: asset1.key });

    // Verify DB state
    const updated = await prisma.product.findUnique({ where: { id: product.id } });
    assert.equal(updated.modelAssetId, asset2.id);
    assert.equal(updated.modelUrl, asset2.key);

    // Cleanup
    await prisma.product.delete({ where: { id: product.id } });
    await prisma.asset.deleteMany({ where: { id: { in: [asset1.id, asset2.id] } } });
  });

  test("previousAsset is null when product had no prior asset", async () => {
    const newAsset = await createAsset(`assets/${PREFIX}/model-fresh.glb`, "MODEL");
    const product = await createProduct(`${PREFIX}-no-prior`, null, `assets/${PREFIX}/any.glb`);

    const { response, body } = await req(`/admin/products/${product.id}/model-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: newAsset.id }),
      headers: withAdmin(),
    });

    assert.equal(response.status, 200);
    assert.equal(body.previousAsset, null);

    await prisma.product.delete({ where: { id: product.id } });
    await prisma.asset.delete({ where: { id: newAsset.id } });
  });
});

// ── PATCH /api/admin/environments/:id/hdr-asset ───────────────────────────────

describe("PATCH /admin/environments/:id/hdr-asset", () => {
  test("requires admin auth", async () => {
    const { response } = await req(`/admin/environments/unknown/hdr-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: randomUUID() }),
    });
    assert.equal(response.status, 401);
  });

  test("returns 404 for unknown environment", async () => {
    const asset = await createAsset(`assets/${PREFIX}/404-hdr.hdr`, "HDR");
    const { response } = await req(`/admin/environments/${PREFIX}-no-such/hdr-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: asset.id }),
      headers: withAdmin(),
    });
    assert.equal(response.status, 404);
    await prisma.asset.delete({ where: { id: asset.id } });
  });

  test("returns 400 when asset is wrong kind (MODEL instead of HDR)", async () => {
    const modelAsset = await createAsset(`assets/${PREFIX}/wrong-env-kind.glb`, "MODEL");
    const hdrAsset = await createAsset(`assets/${PREFIX}/setup-hdr.hdr`, "HDR");
    const env = await createEnvironment(`${PREFIX}-hdr-wrong-kind`, hdrAsset.id, hdrAsset.key);

    const { response, body } = await req(`/admin/environments/${env.id}/hdr-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: modelAsset.id }),
      headers: withAdmin(),
    });
    assert.equal(response.status, 400);
    assert.match(body.message ?? "", /HDR/i);

    await prisma.environment.delete({ where: { id: env.id } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, hdrAsset.id] } } });
  });

  test("returns 400 when HDR asset is not READY", async () => {
    const setupHdr = await createAsset(`assets/${PREFIX}/setup-hdr2.hdr`, "HDR");
    const pendingHdr = await createAsset(`assets/${PREFIX}/pending-hdr.hdr`, "HDR", "PENDING");
    const env = await createEnvironment(`${PREFIX}-hdr-not-ready`, setupHdr.id, setupHdr.key);

    const { response } = await req(`/admin/environments/${env.id}/hdr-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: pendingHdr.id }),
      headers: withAdmin(),
    });
    assert.equal(response.status, 400);

    await prisma.environment.delete({ where: { id: env.id } });
    await prisma.asset.deleteMany({ where: { id: { in: [setupHdr.id, pendingHdr.id] } } });
  });

  test("atomically replaces HDR asset and returns previousAsset", async () => {
    const hdr1 = await createAsset(`assets/${PREFIX}/hdr-v1.hdr`, "HDR");
    const hdr2 = await createAsset(`assets/${PREFIX}/hdr-v2.hdr`, "HDR");
    const env = await createEnvironment(`${PREFIX}-hdr-replace-ok`, hdr1.id, hdr1.key);

    const { response, body } = await req(`/admin/environments/${env.id}/hdr-asset`, {
      method: "PATCH",
      body: JSON.stringify({ assetId: hdr2.id }),
      headers: withAdmin(),
    });

    assert.equal(response.status, 200);
    assert.equal(body.environment.id, env.id);
    assert.equal(body.environment.hdrKey, hdr2.key);
    assert.deepEqual(body.previousAsset, { id: hdr1.id, key: hdr1.key });

    // Verify DB state
    const updated = await prisma.environment.findUnique({ where: { id: env.id } });
    assert.equal(updated.hdrAssetId, hdr2.id);
    assert.equal(updated.hdrUrl, hdr2.key);

    await prisma.environment.delete({ where: { id: env.id } });
    await prisma.asset.deleteMany({ where: { id: { in: [hdr1.id, hdr2.id] } } });
  });
});
