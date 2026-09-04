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

async function publishedProductWithHotspot() {
  const productId = `click-${randomUUID().slice(0, 8)}`;
  const asset = await prisma.asset.create({
    data: { id: randomUUID(), key: `products/${productId}/model.glb`, kind: "MODEL", status: "READY" },
  });
  await prisma.product.create({
    data: { id: productId, name: "Clickable", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Clickable",
        slug: `clickable-${productId}`,
        modelAssetId: asset.id,
        introConfig: { enabled: true, autoPlay: true },
        viewMode: "orbit",
        lightingConfig: { presentation: "daylight" },
        hotspots: [
          { localId: "hs-click", title: "Click me", marker: { position: [0, 1, 0] } },
          { localId: "hs-other", title: "Also click me", marker: { position: [1, 1, 0] } },
        ],
      },
      previewToken: randomUUID(),
    },
  });
  const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
  assert.equal(response.status, 200);
  return { productId, asset };
}

async function cleanup(productId, assetId) {
  await prisma.hotspotClickCount.deleteMany({ where: { productId } });
  await prisma.productPublishedConfig.deleteMany({ where: { productId } });
  await prisma.hotspot.deleteMany({ where: { productId } });
  await prisma.productDraft.deleteMany({ where: { productId } });
  await prisma.product.delete({ where: { id: productId } });
  if (assetId) await prisma.asset.delete({ where: { id: assetId } });
}

test("POST /products/:id/hotspots/:hotspotId/click increments a count-only aggregate, no PII", async () => {
  const { productId, asset } = await publishedProductWithHotspot();
  try {
    const first = await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-click/click`, { method: "POST" });
    assert.equal(first.status, 204);
    const second = await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-click/click`, { method: "POST" });
    assert.equal(second.status, 204);

    const row = await prisma.hotspotClickCount.findUnique({
      where: { productId_hotspotId: { productId, hotspotId: "hs-click" } },
    });
    assert.equal(row.count, 2);

    // No-PII guarantee: the row has no IP/user-agent/timestamp-per-click columns.
    const columns = Object.keys(row).sort();
    assert.deepEqual(columns, ["count", "hotspotId", "id", "productId", "updatedAt"]);
  } finally {
    await cleanup(productId, asset.id);
  }
});

test("click endpoint tracks counts per hotspotId independently", async () => {
  const { productId, asset } = await publishedProductWithHotspot();
  try {
    await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-click/click`, { method: "POST" });
    await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-other/click`, { method: "POST" });
    await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-other/click`, { method: "POST" });

    const rows = await prisma.hotspotClickCount.findMany({ where: { productId }, orderBy: { hotspotId: "asc" } });
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.hotspotId === "hs-click").count, 1);
    assert.equal(rows.find((r) => r.hotspotId === "hs-other").count, 2);
  } finally {
    await cleanup(productId, asset.id);
  }
});

test("click endpoint rejects an oversized hotspotId with 400, no row created", async () => {
  const { productId, asset } = await publishedProductWithHotspot();
  try {
    const response = await fetch(
      `${apiBaseUrl}/products/${productId}/hotspots/${"x".repeat(200)}/click`,
      { method: "POST" },
    );
    assert.equal(response.status, 400);
    const rows = await prisma.hotspotClickCount.findMany({ where: { productId } });
    assert.equal(rows.length, 0);
  } finally {
    await cleanup(productId, asset.id);
  }
});

test("click endpoint silently no-ops for a hotspotId that doesn't belong to the product, no row created", async () => {
  const { productId, asset } = await publishedProductWithHotspot();
  try {
    const response = await fetch(
      `${apiBaseUrl}/products/${productId}/hotspots/not-a-real-hotspot/click`,
      { method: "POST" },
    );
    assert.equal(response.status, 204);
    const rows = await prisma.hotspotClickCount.findMany({ where: { productId } });
    assert.equal(rows.length, 0);
  } finally {
    await cleanup(productId, asset.id);
  }
});

test("click endpoint silently no-ops for an unknown/unpublished product (never reveals existence)", async () => {
  const response = await fetch(`${apiBaseUrl}/products/does-not-exist/hotspots/hs-click/click`, { method: "POST" });
  assert.equal(response.status, 204);
  const rows = await prisma.hotspotClickCount.findMany({ where: { productId: "does-not-exist" } });
  assert.equal(rows.length, 0);
});

test("GET /admin/products/:id/editor surfaces hotspotClickCounts", async () => {
  const { productId, asset } = await publishedProductWithHotspot();
  try {
    await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-click/click`, { method: "POST" });
    await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-click/click`, { method: "POST" });
    await fetch(`${apiBaseUrl}/products/${productId}/hotspots/hs-click/click`, { method: "POST" });

    const { response, body } = await adminRequest(`/${productId}/editor`);
    assert.equal(response.status, 200);
    assert.equal(body.hotspotClickCounts["hs-click"], 3);
  } finally {
    await cleanup(productId, asset.id);
  }
});
