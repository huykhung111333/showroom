import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

async function adminRequest(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}/admin/products${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-admin-api-key": process.env.ADMIN_API_KEY,
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}

async function publishedProduct() {
  const productId = `runtime-mode-${randomUUID().slice(0, 8)}`;
  const asset = await prisma.asset.create({
    data: { id: randomUUID(), key: `products/${productId}/model.glb`, kind: "MODEL", status: "READY" },
  });
  await prisma.product.create({
    data: { id: productId, name: "Runtime Mode Product", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Runtime Mode Product",
        slug: `runtime-mode-${productId}`,
        modelAssetId: asset.id,
        introConfig: { enabled: true, autoPlay: true },
      },
      previewToken: randomUUID(),
    },
  });
  const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
  assert.equal(response.status, 200);
  return { productId, asset };
}

async function cleanup(productId, assetId) {
  await prisma.tourRuntimeModeCount.deleteMany({ where: { productId } });
  await prisma.productPublishedConfig.deleteMany({ where: { productId } });
  await prisma.productDraft.deleteMany({ where: { productId } });
  await prisma.product.delete({ where: { id: productId } });
  if (assetId) await prisma.asset.delete({ where: { id: assetId } });
}

async function postRuntimeMode(productId, mode) {
  return fetch(`${apiBaseUrl}/products/${productId}/runtime-mode`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  });
}

test("POST /products/:id/runtime-mode increments a count-only aggregate, no PII", async () => {
  const { productId, asset } = await publishedProduct();
  try {
    const first = await postRuntimeMode(productId, "new");
    assert.equal(first.status, 204);
    const second = await postRuntimeMode(productId, "new");
    assert.equal(second.status, 204);

    const row = await prisma.tourRuntimeModeCount.findUnique({
      where: { productId_mode: { productId, mode: "new" } },
    });
    assert.equal(row.count, 2);

    const columns = Object.keys(row).sort();
    assert.deepEqual(columns, ["count", "id", "mode", "productId", "updatedAt"]);
  } finally {
    await cleanup(productId, asset.id);
  }
});

test("runtime-mode endpoint tracks counts per mode independently", async () => {
  const { productId, asset } = await publishedProduct();
  try {
    await postRuntimeMode(productId, "new");
    await postRuntimeMode(productId, "legacy-adapter");
    await postRuntimeMode(productId, "legacy-adapter");

    const rows = await prisma.tourRuntimeModeCount.findMany({ where: { productId }, orderBy: { mode: "asc" } });
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.mode === "legacy-adapter").count, 2);
    assert.equal(rows.find((r) => r.mode === "new").count, 1);
  } finally {
    await cleanup(productId, asset.id);
  }
});

test("runtime-mode endpoint rejects an unknown mode with 400, no row created", async () => {
  const { productId, asset } = await publishedProduct();
  try {
    const response = await postRuntimeMode(productId, "not-a-real-mode");
    assert.equal(response.status, 400);
    const rows = await prisma.tourRuntimeModeCount.findMany({ where: { productId } });
    assert.equal(rows.length, 0);
  } finally {
    await cleanup(productId, asset.id);
  }
});

test("runtime-mode endpoint silently no-ops for an unknown/unpublished product (never reveals existence)", async () => {
  const response = await postRuntimeMode("does-not-exist", "new");
  assert.equal(response.status, 204);
  const rows = await prisma.tourRuntimeModeCount.findMany({ where: { productId: "does-not-exist" } });
  assert.equal(rows.length, 0);
});
