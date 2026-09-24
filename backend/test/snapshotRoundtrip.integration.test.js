import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

// T22 / ADR 0001: a field present in the draft must survive draft → publish →
// public API. Publish a rich draft, then read the PUBLIC published config and
// assert every field made it through. Extend RICH_CONFIG when a new snapshot
// field is introduced — this is the shared fixture the contract is pinned to.
test("T22: a rich product draft round-trips through publish to the public config", async () => {
  const productId = `roundtrip-${randomUUID().slice(0, 8)}`;
  const modelAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const imageAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `images/${productId}-hero.png`, kind: "IMAGE", status: "READY" },
  });
  const hdrAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `environments/${productId}.hdr`, kind: "HDR", status: "READY" },
  });
  const environment = await prisma.environment.create({
    data: { id: `env-${productId}`, name: "Roundtrip Studio", hdrUrl: hdrAsset.key, hdrAssetId: hdrAsset.id, status: "PUBLIC" },
  });
  await prisma.product.create({
    data: { id: productId, name: "Roundtrip", modelUrl: modelAsset.key, modelAssetId: modelAsset.id },
  });

  const RICH_CONFIG = {
    name: "Roundtrip Product",
    slug: `roundtrip-${productId}`,
    description: "A fully-populated product used to guard the snapshot contract.",
    modelAssetId: modelAsset.id,
    thumbnailAssetId: imageAsset.id,
    viewMode: "orbit",
    productInfo: { sku: "RT-001", price: "42" },
    environmentConfig: { environmentId: environment.id, intensity: 0.7 },
    backgroundConfig: { mode: "solid", color: "#d9e2ec" },
    floorConfig: { pattern: "grid" },
    lightingConfig: { ambientIntensity: 0.9 },
    cameraConfig: { fov: 55 },
    introConfig: { enabled: true, autoPlay: true, presetId: "dolly_in", durationMs: 1200 },
    gallery: [{ id: "g1", assetId: imageAsset.id, title: "Hero", altText: "Hero shot" }],
    colors: [
      { id: "original", label: "Original", preserveOriginal: true, value: null },
      { id: "c-red", label: "Red", value: "#ff0000", targetMaterialNames: ["Body"] },
    ],
    materials: [{ id: "m-matte", label: "Matte", roughness: 0.8, metalness: 0.1, targetMaterialNames: ["Body"] }],
    defaultColorId: "c-red",
    defaultMaterialId: "m-matte",
    hotspotNavigation: { enabled: true, showNumbers: false },
    hotspots: [{
      localId: "hs1", title: "Detail", description: "A point of interest",
      marker: { position: [0, 1, 0] }, markerPosition: [0, 1, 0],
      focus: { cameraPosition: [0, 1, 3], target: [0, 1, 0] },
      action: { type: "show_panel", title: "Panel", body: "Body" },
    }],
    tour: { enabled: true, autoPlay: false, loopMode: "none", steps: [] },
  };

  try {
    // Save the rich draft, then publish it.
    const patch = await fetch(`${apiBaseUrl}/admin/products/${productId}/draft`, {
      method: "PATCH", headers: { ...adminHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ config: RICH_CONFIG }),
    });
    assert.equal(patch.status, 200);

    const publish = await fetch(`${apiBaseUrl}/admin/products/${productId}/publish`, {
      method: "POST", headers: adminHeaders,
    });
    assert.equal(publish.status, 200, "draft publishes");

    // Read the PUBLIC published config (no preview token).
    const res = await fetch(`${apiBaseUrl}/products/${productId}/config`);
    assert.equal(res.status, 200);
    const pub = await res.json();

    // Scalars / nested config survive.
    assert.equal(pub.name, RICH_CONFIG.name);
    assert.equal(pub.description, RICH_CONFIG.description);
    assert.equal(pub.viewMode, "orbit");
    assert.deepEqual(pub.productInfo, RICH_CONFIG.productInfo);
    assert.equal(pub.environmentConfig.intensity, 0.7);
    assert.deepEqual(pub.backgroundConfig, RICH_CONFIG.backgroundConfig);
    assert.equal(pub.floorConfig.pattern, "grid");
    assert.equal(pub.lightingConfig.ambientIntensity, 0.9);
    assert.equal(pub.cameraConfig.fov, 55);
    assert.equal(pub.introConfig.presetId, "dolly_in");

    // Collections survive with identity preserved.
    assert.equal(pub.gallery.length, 1);
    assert.equal(pub.gallery[0].title, "Hero");
    assert.equal(pub.colors.find((c) => c.id === "c-red")?.value, "#ff0000");
    assert.equal(pub.materials.find((m) => m.id === "m-matte")?.roughness, 0.8);
    assert.equal(pub.defaultColorId, "c-red");
    assert.equal(pub.defaultMaterialId, "m-matte");
    assert.deepEqual(pub.hotspotNavigation, { enabled: true, showNumbers: false });
    assert.equal(pub.hotspots.length, 1);
    assert.equal(pub.hotspots[0].title, "Detail");
    assert.equal(pub.tour.enabled, true);
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.hotspot.deleteMany({ where: { productId } });
    await prisma.tourStep.deleteMany({ where: { productId } });
    await prisma.productColor.deleteMany({ where: { productId } });
    await prisma.productMaterial.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.environment.deleteMany({ where: { id: environment.id } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, imageAsset.id, hdrAsset.id] } } });
  }
});
