import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);
const { applyProductGuidedTourMigration } = await import("../src/lib/guidedTourMigration.js");

let server;
let apiBaseUrl;
const REQUIRED_INTRO_ANIMATION = { enabled: true, autoPlay: true, presetId: "dolly_in" };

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

test("POST / creates product + draft, returns 201 with id and editorUrl", async () => {
  const { response, body } = await adminRequest("/", {
    method: "POST",
    body: JSON.stringify({ name: "Test Chair" }),
  });

  assert.equal(response.status, 201);
  assert.ok(body.id, "id must be present");
  assert.equal(body.name, "Test Chair");
  assert.equal(body.status, "DRAFT");
  assert.ok(body.editorUrl.includes(body.id));

  const draft = await prisma.productDraft.findUnique({ where: { productId: body.id } });
  assert.ok(draft, "ProductDraft must be created");
  // Phase 5/G3: new products default to ordered hotspot navigation, not the
  // retired guided-tour engine — see tasks/plan.md Phase 5.
  assert.deepEqual(draft.configSnapshot, {
    name: "Test Chair",
    hotspotNavigation: { enabled: true, showNumbers: true },
    lightingConfig: {
      presentation: "studio",
      ambientIntensity: 0.6,
      dirIntensity: 1,
      fillIntensity: 0.3,
      shadowEnabled: true,
      sun: { azimuthDegrees: 175, elevationDegrees: 24 },
    },
    backgroundConfig: { mode: "legacy" },
    schemaVersion: 9,
  });

  await prisma.productDraft.deleteMany({ where: { productId: body.id } });
  await prisma.product.delete({ where: { id: body.id } });
});

test("POST / creates a product draft prefilled with a READY model asset", async () => {
  const asset = await prisma.asset.findFirstOrThrow({
    where: { kind: "MODEL", status: "READY" },
  });
  const { response, body } = await adminRequest("/", {
    method: "POST",
    body: JSON.stringify({ name: "Showroom Product", modelAssetId: asset.id }),
  });

  assert.equal(response.status, 201);
  const product = await prisma.product.findUniqueOrThrow({
    where: { id: body.id },
    include: { draft: true },
  });
  assert.equal(product.modelAssetId, asset.id);
  assert.equal(product.modelUrl, asset.key);
  assert.equal(product.draft.configSnapshot.modelAssetId, asset.id);
  assert.equal(product.draft.configSnapshot.modelKey, asset.key);
  assert.match(product.draft.configSnapshot.modelUrl, /models\//);

  await prisma.product.delete({ where: { id: body.id } });
});

test("POST / rejects missing name with 400", async () => {
  const { response } = await adminRequest("/", {
    method: "POST",
    body: JSON.stringify({}),
  });
  assert.equal(response.status, 400);
});

test("POST / requires auth", async () => {
  const response = await fetch(`${apiBaseUrl}/admin/products/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Test" }),
  });
  assert.equal(response.status, 401);
});

test("GET /product-presets requires auth", async () => {
  const response = await fetch(`${apiBaseUrl}/admin/product-presets`);
  assert.equal(response.status, 401);
});

test("GET /product-presets returns an empty list when preset storage is not configured", async () => {
  const response = await fetch(`${apiBaseUrl}/admin/product-presets?category=lighting`, {
    headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.presets, []);
});

test("GET /:id/editor returns product, draft, checklist", async () => {
  const productId = `editor-test-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Editor Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        schemaVersion: 2,
        name: "Editor Test",
        slug: "editor-test",
        introConfig: { enabled: true, autoPlay: false },
        lightingConfig: {
          presentation: "daylight",
          sun: { azimuthDegrees: 180, elevationDegrees: 45 },
        },
      },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/editor`);
    assert.equal(response.status, 200);
    assert.equal(body.product.id, productId);
    assert.ok(body.draft, "draft must be present");
    assert.ok(body.checklist, "checklist must be present");
    assert.equal(typeof body.checklist.valid, "boolean");
    assert.ok(Array.isArray(body.checklist.errors));
    assert.ok(Array.isArray(body.checklist.warnings));
    assert.ok(body.checklist.errors.some((error) => error.code === "INTRO_ANIMATION_REQUIRED"));
    assert.equal(body.publishedConfig, null);
    assert.equal(body.draft.configSnapshot.schemaVersion, 9);
    assert.deepEqual(body.draft.configSnapshot.lightingConfig.sun, { azimuthDegrees: 175, elevationDegrees: 24 });
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("GET /:id/editor lets a system operator repair stale gallery asset references", async () => {
  const productId = `editor-ready-${randomUUID().slice(0, 8)}`;
  const modelAsset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });
  const staleGalleryAssetId = randomUUID();

  await prisma.product.create({
    data: {
      id: productId,
      name: "Repairable Editor Product",
      slug: `repairable-${randomUUID().slice(0, 8)}`,
      modelUrl: modelAsset.key,
      modelAssetId: modelAsset.id,
    },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      previewToken: randomUUID(),
      configSnapshot: {
        name: "Repairable Editor Product",
        slug: `repairable-${randomUUID().slice(0, 8)}`,
        modelAssetId: modelAsset.id,
        gallery: [{ id: "stale-gallery-item", assetId: staleGalleryAssetId, altText: "Stale image" }],
      },
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/editor`);

    assert.equal(response.status, 200);
    assert.equal(body.product.modelAsset.status, "READY");
    assert.ok(body.draft, "the repairable draft must still load");
    assert.ok(
      body.checklist.errors.some((error) => error.code === "GALLERY_IMAGE_NOT_FOUND"),
      "the stale reference must be exposed as an actionable publish blocker",
    );
  } finally {
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: modelAsset.id } });
  }
});

test("GET /api/products/:id/config supports draft preview token", async () => {
  const productId = `preview-product-${randomUUID().slice(0, 8)}`;
  const previewToken = randomUUID();
  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });
  const imageAsset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `images/${productId}-hero.png`,
      kind: "IMAGE",
      status: "READY",
    },
  });
  await prisma.product.create({
    data: { id: productId, name: "Published Name", modelUrl: asset.key, modelAssetId: asset.id, status: "PUBLISHED" },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      previewToken,
      previewTokenExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      configSnapshot: {
        schemaVersion: 2,
        name: "Draft Preview Name",
        slug: "draft-preview-name",
        modelAssetId: asset.id,
        gallery: [{ id: "gallery-1", assetId: imageAsset.id, title: "Hero", altText: "Hero image" }],
        thumbnailAssetId: imageAsset.id,
        hotspotNavigation: { enabled: true, showNumbers: false },
        colors: [{ id: "color-preview", label: "Preview", value: "#ffffff", preserveOriginal: true }],
        lightingConfig: {
          presentation: "daylight",
          sun: { azimuthDegrees: 180, elevationDegrees: 45 },
        },
      },
    },
  });
  await prisma.productPublishedConfig.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        schemaVersion: 2,
        name: "Published Daylight Name",
        slug: "published-daylight-name",
        lightingConfig: {
          presentation: "daylight",
          sun: { azimuthDegrees: 180, elevationDegrees: 45 },
        },
      },
    },
  });

  try {
    const ok = await fetch(`${apiBaseUrl}/products/${productId}/config?preview=${previewToken}`, {
      headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
    });
    const body = await ok.json();
    assert.equal(ok.status, 200);
    assert.equal(body.name, "Draft Preview Name");
    assert.equal(body.colors[0].id, "color-preview");
    assert.deepEqual(body.hotspotNavigation, { enabled: true, showNumbers: false });
    assert.match(body.modelUrl, /model\.glb/);
    assert.equal(body.gallery[0].assetId, imageAsset.id);
    assert.match(body.gallery[0].url, /images\/preview-product-/);
    assert.deepEqual(body.lightingConfig.sun, { azimuthDegrees: 175, elevationDegrees: 24 });
    assert.equal(body.publishedConfig.configSnapshot.schemaVersion, 9);

    // T9: preview responses must not leak the bearer token via Referer.
    assert.equal(ok.headers.get("referrer-policy"), "no-referrer");

    const published = await fetch(`${apiBaseUrl}/products/${productId}/config`, {
      headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
    });
    const publishedBody = await published.json();
    assert.equal(published.status, 200);
    assert.deepEqual(publishedBody.lightingConfig.sun, { azimuthDegrees: 175, elevationDegrees: 24 });
    assert.equal(publishedBody.publishedConfig.configSnapshot.schemaVersion, 9);
    assert.equal("roomSkinId" in publishedBody, false);

    await prisma.productPublishedConfig.update({
      where: { productId },
      data: {
        configSnapshot: {
          schemaVersion: 4,
          name: "Published Daylight Name",
          slug: "published-daylight-name",
          viewMode: "orbit",
          lightingConfig: { presentation: "daylight" },
          roomSkinId: "retired-skin",
        },
      },
    });
    const fallback = await fetch(`${apiBaseUrl}/products/${productId}/config`);
    const fallbackBody = await fallback.json();
    assert.equal(fallback.status, 200);
    assert.equal(fallbackBody.viewMode, "orbit");
    assert.equal("roomSkinId" in fallbackBody, false);
    assert.equal("roomSkinId" in fallbackBody.publishedConfig.configSnapshot, false);

    const bad = await fetch(`${apiBaseUrl}/products/${productId}/config?preview=wrong-token`, {
      headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
    });
    assert.equal(bad.status, 404);

    // T9: an expired token is a 404, indistinguishable from a wrong token.
    await prisma.productDraft.update({
      where: { productId },
      data: { previewTokenExpiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await fetch(`${apiBaseUrl}/products/${productId}/config?preview=${previewToken}`, {
      headers: { "x-admin-api-key": process.env.ADMIN_API_KEY },
    });
    assert.equal(expired.status, 404);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
    await prisma.asset.delete({ where: { id: imageAsset.id } });
  }
});

test("T9: rotating a product's preview token invalidates the old link", async () => {
  const productId = `preview-rotate-${randomUUID().slice(0, 8)}`;
  const asset = await prisma.asset.create({
    data: { id: randomUUID(), key: `products/${productId}/m.glb`, kind: "MODEL", status: "READY" },
  });
  await prisma.product.create({
    data: { id: productId, name: "Rotate", modelUrl: asset.key, modelAssetId: asset.id, status: "DRAFT" },
  });
  const initial = await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      previewToken: randomUUID(),
      previewTokenExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      configSnapshot: { name: "Rotate", slug: `rotate-${productId}`, modelAssetId: asset.id },
    },
  });
  const previewUrl = (token) => `${apiBaseUrl}/products/${productId}/config?preview=${token}`;
  try {
    const oldToken = initial.previewToken;
    assert.equal((await fetch(previewUrl(oldToken))).status, 200, "old token works before rotation");

    const { response, body } = await adminRequest(`/${productId}/preview/rotate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.previewToken && body.previewToken !== oldToken, "returns a fresh token");
    assert.ok(body.previewTokenExpiresAt, "returns an expiry");

    assert.equal((await fetch(previewUrl(oldToken))).status, 404, "old token no longer resolves");
    assert.equal((await fetch(previewUrl(body.previewToken))).status, 200, "new token resolves");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("PATCH /:id/draft merges config into draft snapshot", async () => {
  const productId = `draft-test-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Draft Merge Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Old Name" },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config: { name: "New Name", slug: "new-slug", hotspotNavigation: { enabled: true, showNumbers: true } } }),
    });
    assert.equal(response.status, 200);
    assert.ok(body.updatedAt);

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.equal(draft.configSnapshot.name, "New Name");
    assert.equal(draft.configSnapshot.slug, "new-slug");
    assert.deepEqual(draft.configSnapshot.hotspotNavigation, { enabled: true, showNumbers: true });
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PATCH /:id/draft persists Product Daylight safely and rejects an invalid window sun", async () => {
  const productId = `daylight-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Daylight", modelUrl: "" } });
  await prisma.productDraft.create({
    data: { id: randomUUID(), productId, configSnapshot: { name: "Daylight" }, previewToken: randomUUID() },
  });

  try {
    const saved = await adminRequest(`/${productId}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config: {
        lightingConfig: {
          presentation: "daylight",
          ambientIntensity: 0.4,
          dirIntensity: 2,
          fillIntensity: 0.2,
          shadowEnabled: true,
          sun: { azimuthDegrees: 205, elevationDegrees: 14 },
          hdrPublicUrl: "https://assets.example/should-not-persist.hdr",
        },
      } }),
    });
    assert.equal(saved.response.status, 200);
    const draft = await prisma.productDraft.findUniqueOrThrow({ where: { productId } });
    assert.deepEqual(draft.configSnapshot.lightingConfig, {
      presentation: "daylight",
      ambientIntensity: 0.4,
      dirIntensity: 2,
      fillIntensity: 0.2,
      shadowEnabled: true,
      sun: { azimuthDegrees: 205, elevationDegrees: 14 },
    });
    assert.equal("roomSkinId" in draft.configSnapshot, false);

    const invalid = await adminRequest(`/${productId}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config: { lightingConfig: { presentation: "daylight", sun: { azimuthDegrees: 90, elevationDegrees: 22 } } } }),
    });
    assert.equal(invalid.response.status, 400);
    assert.equal(invalid.body.details.validationErrors[0].code, "INVALID_PRODUCT_SUN_AZIMUTH");

    const invalidDaylightView = await adminRequest(`/${productId}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config: {
        viewMode: "showcase",
        lightingConfig: { presentation: "daylight" },
      } }),
    });
    assert.equal(invalidDaylightView.response.status, 400);
    assert.ok(invalidDaylightView.body.details.validationErrors.some(
      (error) => error.code === "INVALID_PRODUCT_DAYLIGHT_VIEW_MODE",
    ));

    const invalidViewMode = await adminRequest(`/${productId}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config: { viewMode: "retired-view-mode" } }),
    });
    assert.equal(invalidViewMode.response.status, 400);
    assert.ok(invalidViewMode.body.details.validationErrors.some(
      (error) => error.code === "INVALID_PRODUCT_VIEW_MODE",
    ));

    await prisma.productDraft.update({
      where: { productId },
      data: {
        configSnapshot: {
          schemaVersion: 3,
          name: "Daylight",
          slug: productId,
          viewMode: "showcase",
          lightingConfig: { presentation: "daylight" },
        },
      },
    });
    const invalidPublish = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(invalidPublish.response.status, 400);
    assert.ok(invalidPublish.body.details.validationErrors.some(
      (error) => error.code === "INVALID_PRODUCT_DAYLIGHT_VIEW_MODE",
    ));

  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("T8: optimistic revision rejects a stale baseRevision (409) and advances on success", async () => {
  const productId = `revision-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Rev", modelUrl: "" } });
  await prisma.productDraft.create({
    data: { id: randomUUID(), productId, configSnapshot: { name: "Rev" }, revision: 1 },
  });

  const patch = (payload) => adminRequest(`/${productId}/draft`, { method: "PATCH", body: JSON.stringify(payload) });
  try {
    // Save at the current revision → success, revision advances to 2.
    const first = await patch({ config: { name: "A" }, baseRevision: 1 });
    assert.equal(first.response.status, 200);
    assert.equal(first.body.revision, 2);

    // A second client still on revision 1 is stale → 409, draft unchanged.
    const stale = await patch({ config: { name: "B" }, baseRevision: 1 });
    assert.equal(stale.response.status, 409);
    assert.equal(stale.body.details.code, "DRAFT_REVISION_CONFLICT");
    assert.equal(stale.body.details.currentRevision, 2);
    assert.equal((await prisma.productDraft.findUnique({ where: { productId } })).configSnapshot.name, "A");

    // Re-syncing to the current revision succeeds.
    const resync = await patch({ config: { name: "C" }, baseRevision: 2 });
    assert.equal(resync.response.status, 200);
    assert.equal(resync.body.revision, 3);

    // A legacy client that omits baseRevision still works (no conflict check).
    const legacy = await patch({ config: { name: "D" } });
    assert.equal(legacy.response.status, 200);
    assert.equal(legacy.body.revision, 4);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PATCH /:id/draft creates draft if none exists", async () => {
  const productId = `draft-create-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "No Draft Yet", modelUrl: "" } });

  try {
    const { response } = await adminRequest(`/${productId}/draft`, {
      method: "PATCH",
      body: JSON.stringify({ config: { name: "No Draft Yet", slug: "no-draft-yet" } }),
    });
    assert.equal(response.status, 200);

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.ok(draft, "draft must be created");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns blocking error when model is missing", async () => {
  const productId = `validate-no-model-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "No Model", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "No Model", slug: "no-model" },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.valid, false);
    assert.ok(body.errors.some((e) => e.code === "MISSING_MODEL"));
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns blocking error when slug is missing", async () => {
  const productId = `validate-no-slug-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "No Slug", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "No Slug" },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.valid, false);
    assert.ok(body.errors.some((e) => e.code === "MISSING_SLUG"));
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns blocking error when slug already exists", async () => {
  const existingProductId = `validate-slug-existing-${randomUUID().slice(0, 8)}`;
  const productId = `validate-slug-target-${randomUUID().slice(0, 8)}`;
  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: existingProductId, name: "Existing Slug", slug: "duplicate-slug", modelUrl: "" },
  });
  await prisma.product.create({
    data: { id: productId, name: "Target Slug", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Target Slug", slug: "duplicate-slug", modelAssetId: asset.id },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.valid, false);
    assert.ok(body.errors.some((e) => e.code === "SLUG_ALREADY_EXISTS"));
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: { in: [productId, existingProductId] } } });
    await prisma.asset.delete({ where: { id: asset.id } }).catch(() => {});
  }
});

test("POST /:id/validate rejects variants without material targets", async () => {
  const productId = `validate-target-${randomUUID().slice(0, 8)}`;
  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Variant Targets", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Variant Targets",
        slug: "variant-targets",
        modelAssetId: asset.id,
        colors: [{ id: "color-1", label: "White", value: "#ffffff", preserveOriginal: false, targetMaterialNames: [] }],
        materials: [{ id: "mat-1", label: "Matte", roughness: 0.5, metalness: 0, preserveOriginal: false, targetMaterialNames: [] }],
      },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.valid, false);
    assert.ok(body.errors.some((e) => e.code === "VARIANT_MISSING_TARGET" && e.field === "colors"));
    assert.ok(body.errors.some((e) => e.code === "VARIANT_MISSING_TARGET" && e.field === "materials"));
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("POST /:id/publish returns 400 when validation fails", async () => {
  const productId = `publish-fail-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Unpublishable", modelUrl: "" } });

  try {
    const { response, body } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 400);
    assert.ok(body.details?.validationErrors?.length > 0);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/publish succeeds with valid draft, creates PublishedConfig, sets PUBLISHED", async () => {
  const productId = `publish-ok-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Publishable", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Publishable",
        slug: "publishable",
        modelAssetId: asset.id,
        introConfig: REQUIRED_INTRO_ANIMATION,
      },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.status, "PUBLISHED");

    const published = await prisma.productPublishedConfig.findUnique({ where: { productId } });
    assert.ok(published, "PublishedConfig must be created");
    assert.equal(published.configSnapshot.slug, "publishable");

    const product = await prisma.product.findUnique({ where: { id: productId } });
    assert.equal(product.status, "PUBLISHED");
    assert.equal(product.slug, "publishable");
    assert.equal(product.modelAssetId, asset.id);
    assert.equal(product.modelUrl, asset.key);
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("publish preserves schema-v2 hotspot style + easing in the config snapshot", async () => {
  const productId = `publish-v2-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Styled", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Styled",
        slug: "styled-hotspot",
        modelAssetId: asset.id,
        introConfig: REQUIRED_INTRO_ANIMATION,
        hotspots: [
          {
            localId: "hs-styled",
            title: "Styled point",
            marker: {
              position: [1, 2, 3],
              normal: [0, 1, 0],
              anchorMode: "surface",
              style: { shape: "icon", icon: "info", color: "#ff8800", size: "l", idleAnimation: "ring" },
            },
            focus: {
              enabled: true,
              cameraPosition: [0, 1, 4],
              target: [1, 2, 3],
              transitionPreset: "dolly_in",
              easingId: "back",
              durationMs: 1200,
            },
            action: { type: "show_panel" },
          },
        ],
      },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 200);

    // Rich hotspot fields must round-trip losslessly through the published
    // config snapshot — no relational Hotspot column carries them (SPEC §3.1).
    const published = await prisma.productPublishedConfig.findUnique({ where: { productId } });
    const publishedHotspot = published.configSnapshot.hotspots[0];
    assert.equal(publishedHotspot.marker.style.shape, "icon");
    assert.equal(publishedHotspot.marker.style.color, "#ff8800");
    assert.equal(publishedHotspot.marker.style.idleAnimation, "ring");
    assert.equal(publishedHotspot.focus.easingId, "back");
    assert.equal(publishedHotspot.focus.transitionPreset, "dolly_in");
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.hotspot.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("publish resolves hotspot action.media.assetKey to a public URL on the served product", async () => {
  const productId = `publish-media-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Media Hotspot", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Media Hotspot",
        slug: "media-hotspot",
        modelAssetId: asset.id,
        introConfig: REQUIRED_INTRO_ANIMATION,
        hotspots: [
          {
            localId: "hs-media",
            title: "Detail shot",
            marker: { position: [1, 2, 3], normal: [0, 1, 0], anchorMode: "surface" },
            action: { type: "show_panel", media: { type: "image", assetKey: "images/detail-shot.jpg", alt: "Close-up" } },
          },
        ],
      },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 200);

    // Stored snapshot keeps the safe relative assetKey (no URL persisted).
    const published = await prisma.productPublishedConfig.findUnique({ where: { productId } });
    assert.equal(published.configSnapshot.hotspots[0].action.media.assetKey, "images/detail-shot.jpg");

    // The served public product resolves it to a URL the viewer can render directly.
    const publicResponse = await fetch(`${apiBaseUrl}/products/${productId}/config`);
    const publicBody = await publicResponse.json();
    assert.equal(publicResponse.status, 200);
    assert.equal(publicBody.hotspots[0].action.media.assetKey, "images/detail-shot.jpg");
    assert.equal(publicBody.hotspots[0].action.media.url, "http://cdn.example/storage/images/detail-shot.jpg");
    assert.equal(publicBody.hotspots[0].action.media.alt, "Close-up");

    // GET /:id (product detail, distinct from /:id/config) must serve the
    // same schema-v2 hotspot data, not the lossy relational projection.
    const detailResponse = await fetch(`${apiBaseUrl}/products/${productId}`);
    const detailBody = await detailResponse.json();
    assert.equal(detailResponse.status, 200);
    assert.equal(detailBody.hotspots[0].marker.position[0], 1);
    assert.equal(detailBody.hotspots[0].action.media.assetKey, "images/detail-shot.jpg");
    assert.equal(detailBody.hotspots[0].action.media.url, "http://cdn.example/storage/images/detail-shot.jpg");
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.hotspot.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("POST /:id/revert restores draft from published config", async () => {
  const productId = `revert-test-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Revert Me", modelUrl: asset.key, modelAssetId: asset.id, slug: "revert-me", status: "PUBLISHED" },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Edited After Publish", floorConfig: { color: "#ff0000" } },
      previewToken: randomUUID(),
    },
  });
  await prisma.productPublishedConfig.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Revert Me", slug: "revert-me", modelAssetId: asset.id },
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/revert`, { method: "POST" });
    assert.equal(response.status, 200);

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.equal(draft.configSnapshot.name, "Revert Me");
    assert.equal(draft.configSnapshot.slug, "revert-me");
    assert.equal(draft.configSnapshot.floorConfig, undefined);
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("POST /:id/revert returns 404 when no published config exists", async () => {
  const productId = `revert-404-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Never Published", modelUrl: "" } });

  try {
    const { response } = await adminRequest(`/${productId}/revert`, { method: "POST" });
    assert.equal(response.status, 404);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PUT /:id/hotspots stores hotspot array in draft configSnapshot", async () => {
  const productId = `hotspot-put-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Hotspot Product", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Hotspot Product" },
      previewToken: randomUUID(),
    },
  });

  const hotspots = [
    {
      localId: "hs-1",
      markerPosition: [0, 1, 0],
      cameraPosition: [0, 1.5, 2],
      target: [0, 1, 0],
      title: "Detail A",
      description: "Shows detail A",
      iconType: "info",
      actionType: "show_text",
      visibilityRule: "always",
    },
    {
      localId: "hs-2",
      markerPosition: [1, 0.5, -0.5],
      title: "Detail B",
      description: "",
      iconType: "zoom",
      actionType: "zoom_in",
      visibilityRule: "always",
    },
  ];

  try {
    const { response, body } = await adminRequest(`/${productId}/hotspots`, {
      method: "PUT",
      body: JSON.stringify({ hotspots }),
    });
    assert.equal(response.status, 200);
    assert.equal(body.hotspots.length, 2);
    assert.equal(body.hotspots[0].localId, "hs-1");
    assert.equal(body.hotspots[0].title, "Detail A");

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.equal(draft.configSnapshot.hotspots?.length, 2);
    assert.equal(draft.configSnapshot.name, "Hotspot Product");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PUT /:id/hotspots replaces existing hotspots", async () => {
  const productId = `hotspot-replace-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Replace Hotspots", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Replace Hotspots",
        hotspots: [{ localId: "old-hs", markerPosition: [0, 0, 0], title: "Old" }],
      },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/hotspots`, {
      method: "PUT",
      body: JSON.stringify({ hotspots: [] }),
    });
    assert.equal(response.status, 200);
    assert.equal(body.hotspots.length, 0);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PUT /:id/hotspots rejects invalid markerPosition with 400", async () => {
  const productId = `hotspot-invalid-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Invalid Hotspot", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Invalid Hotspot" },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response } = await adminRequest(`/${productId}/hotspots`, {
      method: "PUT",
      body: JSON.stringify({
        hotspots: [{ localId: "bad", markerPosition: "not-an-array", title: "Bad" }],
      }),
    });
    assert.equal(response.status, 400);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PUT /:id/hotspots rejects an oversized action.richBody with 400", async () => {
  const productId = `hotspot-richbody-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Rich Body Cap", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Rich Body Cap" },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response } = await adminRequest(`/${productId}/hotspots`, {
      method: "PUT",
      body: JSON.stringify({
        hotspots: [{
          localId: "hs-1",
          markerPosition: [0, 0, 0],
          title: "Big",
          action: { type: "show_panel", richBody: "x".repeat(20001) },
        }],
      }),
    });
    assert.equal(response.status, 400);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PATCH /:id/draft rejects hotspot media.type='image' pointing at a non-IMAGE asset", async () => {
  const productId = `hotspot-media-kind-${randomUUID().slice(0, 8)}`;
  const modelAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  await prisma.product.create({
    data: { id: productId, name: "Media Kind Mismatch", modelUrl: modelAsset.key, modelAssetId: modelAsset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Media Kind Mismatch" },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/draft`, {
      method: "PATCH",
      body: JSON.stringify({
        config: {
          name: "Media Kind Mismatch",
          hotspots: [
            {
              localId: "hs-1",
              marker: { position: [0, 0, 0] },
              // Points at the MODEL asset's own key, mislabeled as image media.
              action: { type: "show_panel", media: { type: "image", assetKey: modelAsset.key } },
            },
          ],
        },
      }),
    });
    assert.equal(response.status, 400);
    assert.match(body.message, /image asset/);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: modelAsset.id } });
  }
});

test("POST /:id/preset rejects a preset whose category is outside the known allowlist", async () => {
  const productId = `preset-bad-category-${randomUUID().slice(0, 8)}`;
  const originalSnapshot = { name: "Bad Preset Category" };
  await prisma.product.create({ data: { id: productId, name: "Bad Preset Category", modelUrl: "" } });
  await prisma.productDraft.create({
    data: { id: randomUUID(), productId, configSnapshot: originalSnapshot, previewToken: randomUUID() },
  });
  // preset.category is a free-text column, not a Prisma enum, so an
  // unsupported value (e.g. from a bad migration or a future admin UI bug)
  // can only be produced with a direct write, same as this test does.
  const preset = await prisma.productPreset.create({
    data: { id: randomUUID(), name: `Bad category ${randomUUID()}`, category: "not_a_real_category", config: { x: 1 } },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/preset`, {
      method: "POST",
      body: JSON.stringify({ presetId: preset.id, mergeMode: "replace" }),
    });
    assert.equal(response.status, 400);
    assert.match(body.message, /Unsupported preset category/);

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.deepEqual(draft.configSnapshot, originalSnapshot, "a rejected preset must never write into the draft snapshot");
  } finally {
    await prisma.productPreset.delete({ where: { id: preset.id } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PUT /:id/tour stores tour config and steps in draft", async () => {
  const productId = `tour-put-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Tour Product", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Tour Product" },
      previewToken: randomUUID(),
    },
  });

  const tour = {
    enabled: true,
    autoPlay: false,
    loopMode: "loop",
    steps: [
      {
        localId: "ts-1",
        order: 0,
        title: "Front View",
        description: "Shows the product from the front",
        cameraPosition: [0, 1, 3],
        cameraTarget: [0, 0, 0],
        transitionPreset: "smooth_orbit",
        duration: 2000,
        dwellDuration: 3000,
      },
      {
        localId: "ts-2",
        order: 1,
        title: "Side View",
        description: "",
        cameraPosition: [3, 1, 0],
        cameraTarget: [0, 0, 0],
        transitionPreset: "fly_in",
        duration: 1500,
        dwellDuration: 2500,
      },
    ],
  };

  try {
    const { response, body } = await adminRequest(`/${productId}/tour`, {
      method: "PUT",
      body: JSON.stringify({ tour }),
    });
    assert.equal(response.status, 200);
    assert.equal(body.tour.enabled, true);
    assert.equal(body.tour.loopMode, "loop");
    assert.equal(body.tour.steps.length, 2);
    assert.equal(body.tour.steps[0].title, "Front View");

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.equal(draft.configSnapshot.tour?.steps?.length, 2);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("PUT /:id/tour rejects invalid transitionPreset with 400", async () => {
  const productId = `tour-invalid-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Tour Invalid", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Tour Invalid" },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response } = await adminRequest(`/${productId}/tour`, {
      method: "PUT",
      body: JSON.stringify({
        tour: {
          enabled: true,
          autoPlay: false,
          loopMode: "none",
          steps: [{
            localId: "ts-bad",
            order: 0,
            title: "Bad step",
            description: "",
            cameraPosition: [0, 1, 3],
            cameraTarget: [0, 0, 0],
            transitionPreset: "teleport",
            duration: 2000,
            dwellDuration: 3000,
          }],
        },
      }),
    });
    assert.equal(response.status, 400);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

// ── T2: validate hotspot + tour rules ────────────────────────────────────────

test("POST /:id/validate returns HOTSPOT_MISSING_TITLE when hotspot title is empty", async () => {
  const productId = `val-hs-title-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "HS Title Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "HS Title Test", slug: "hs-title-test",
        hotspots: [{ localId: "hs-1", title: "", markerPosition: [0, 1, 0] }],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "HOTSPOT_MISSING_TITLE"), "expected HOTSPOT_MISSING_TITLE");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns HOTSPOT_INVALID_POSITION when markerPosition is not a 3-float array", async () => {
  const productId = `val-hs-pos-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "HS Pos Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "HS Pos Test", slug: "hs-pos-test",
        hotspots: [{ localId: "hs-1", title: "Good title", markerPosition: [0, 1] }],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "HOTSPOT_INVALID_POSITION"), "expected HOTSPOT_INVALID_POSITION");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns HOTSPOT_DUPLICATE_ID when two hotspots share a localId", async () => {
  const productId = `val-hs-dup-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "HS Dup Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "HS Dup Test", slug: "hs-dup-test",
        hotspots: [
          { localId: "hs-same", title: "First", markerPosition: [0, 1, 0] },
          { localId: "hs-same", title: "Second", markerPosition: [1, 0, 0] },
        ],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "HOTSPOT_DUPLICATE_ID"), "expected HOTSPOT_DUPLICATE_ID");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns TOUR_STEP_MISSING_TITLE when step title is empty", async () => {
  const productId = `val-ts-title-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Tour Title Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Tour Title Test", slug: "tour-title-test",
        tour: { enabled: true, steps: [{ localId: "ts-1", order: 0, title: "", cameraPosition: [0,1,3], cameraTarget: [0,0,0] }] },
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "TOUR_STEP_MISSING_TITLE"), "expected TOUR_STEP_MISSING_TITLE");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns TOUR_STEP_INVALID_POSITION when cameraPosition is wrong", async () => {
  const productId = `val-ts-pos-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Tour Pos Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Tour Pos Test", slug: "tour-pos-test",
        tour: { enabled: true, steps: [{ localId: "ts-1", order: 0, title: "Good", cameraPosition: "bad", cameraTarget: [0,0,0] }] },
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "TOUR_STEP_INVALID_POSITION"), "expected TOUR_STEP_INVALID_POSITION");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns TOUR_STEP_INVALID_HOTSPOT_REF when hotspotId does not match any hotspot localId", async () => {
  const productId = `val-ts-hsref-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Tour HS Ref Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Tour HS Ref Test", slug: "tour-hs-ref-test",
        hotspots: [{ localId: "hs-real", title: "Real", markerPosition: [0,1,0] }],
        tour: {
          enabled: true,
          steps: [{
            localId: "ts-1", order: 0, title: "Step", cameraPosition: [0,1,3], cameraTarget: [0,0,0],
            hotspotId: "hs-ghost",
          }],
        },
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "TOUR_STEP_INVALID_HOTSPOT_REF"), "expected TOUR_STEP_INVALID_HOTSPOT_REF");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns TOUR_STEP_DUPLICATE_ID when two steps share a localId", async () => {
  const productId = `val-ts-dup-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Tour Dup Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Tour Dup Test", slug: "tour-dup-test",
        tour: {
          enabled: true,
          steps: [
            { localId: "ts-1", order: 0, title: "First", cameraPosition: [0,1,3], cameraTarget: [0,0,0] },
            { localId: "ts-1", order: 1, title: "Second", cameraPosition: [1,1,3], cameraTarget: [0,0,0] },
          ],
        },
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "TOUR_STEP_DUPLICATE_ID"), "expected TOUR_STEP_DUPLICATE_ID");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns TOUR_STEP_INVALID_DURATION when dwellDuration is out of bounds", async () => {
  const productId = `val-ts-dwell-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Tour Dwell Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Tour Dwell Test", slug: "tour-dwell-test",
        tour: {
          enabled: true,
          steps: [{ localId: "ts-1", order: 0, title: "Step", cameraPosition: [0,1,3], cameraTarget: [0,0,0], dwellDuration: 999999 }],
        },
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "TOUR_STEP_INVALID_DURATION"), "expected TOUR_STEP_INVALID_DURATION");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

// ── end T2 ───────────────────────────────────────────────────────────────────

test("POST /:id/validate returns HOTSPOT_INVALID_ACTION_URL for unsafe hotspot URL action", async () => {
  const productId = `val-hs-url-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "HS URL Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "HS URL Test", slug: "hs-url-test",
        hotspots: [{
          localId: "hs-1",
          title: "URL",
          marker: { position: [0, 1, 0], normal: [0, 1, 0], anchorMode: "floor" },
          action: { type: "open_url", url: "javascript:alert(1)" },
        }],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "HOTSPOT_INVALID_ACTION_URL"), "expected HOTSPOT_INVALID_ACTION_URL");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate checks gallery image assets", async () => {
  const productId = `validate-gallery-${randomUUID().slice(0, 8)}`;
  const modelAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `products/${productId}/model.glb`, kind: "MODEL", status: "READY" },
  });
  const imageAsset = await prisma.asset.create({
    data: { id: randomUUID(), key: `images/${productId}.png`, kind: "IMAGE", status: "READY" },
  });
  await prisma.product.create({
    data: { id: productId, name: "Gallery Product", modelUrl: modelAsset.key, modelAssetId: modelAsset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: {
        name: "Gallery Product",
        slug: "gallery-product",
        modelAssetId: modelAsset.id,
        introConfig: REQUIRED_INTRO_ANIMATION,
        thumbnailAssetId: imageAsset.id,
        gallery: [{ id: "gallery-1", assetId: imageAsset.id, title: "Hero" }],
      },
      previewToken: randomUUID(),
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.valid, true);
    assert.ok(body.warnings.some((warning) => warning.code === "GALLERY_IMAGE_MISSING_ALT"));

    const draft = await prisma.productDraft.update({
      where: { productId },
      data: {
        configSnapshot: {
          name: "Gallery Product",
          slug: "gallery-product",
          modelAssetId: modelAsset.id,
          introConfig: REQUIRED_INTRO_ANIMATION,
          gallery: [{ id: "gallery-1", assetId: modelAsset.id, altText: "Wrong kind" }],
        },
      },
    });
    assert.ok(draft);
    const invalid = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(invalid.response.status, 200);
    assert.equal(invalid.body.valid, false);
    assert.ok(invalid.body.errors.some((error) => error.code === "GALLERY_IMAGE_INVALID_KIND"));
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: modelAsset.id } });
    await prisma.asset.delete({ where: { id: imageAsset.id } });
  }
});

test("POST /:id/validate returns HOTSPOT_INVALID_ACTION_REF for missing hotspot action refs", async () => {
  const productId = `val-hs-ref-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "HS Ref Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "HS Ref Test", slug: "hs-ref-test",
        hotspots: [{
          localId: "hs-1",
          title: "Tour",
          markerPosition: [0, 1, 0],
          action: { type: "play_tour_step", tourStepId: "missing-step" },
        }],
        tour: { enabled: true, steps: [] },
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "HOTSPOT_INVALID_ACTION_REF"), "expected HOTSPOT_INVALID_ACTION_REF");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/publish syncs tour steps to TourStep table with transitionPreset", async () => {
  const productId = `publish-tour-sync-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model-tour.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Tour Sync Product", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      previewToken: randomUUID(),
      configSnapshot: {
        name: "Tour Sync Product",
        slug: "tour-sync-product",
        modelAssetId: asset.id,
        introConfig: REQUIRED_INTRO_ANIMATION,
        hotspotNavigation: { enabled: true, showNumbers: true },
        hotspots: [
          {
            localId: "hs-local-1",
            marker: {
              position: [0, 1, 0],
              normal: [0, 1, 0],
              anchorMode: "surface",
              anchor: {
                type: "mesh_surface",
                objectPath: "Root[0]/Mesh[0]",
                objectName: "Mesh",
                materialName: "Paint",
                faceIndex: 2,
                localPosition: [0, 0.5, 0],
                localNormal: [0, 1, 0],
                worldPosition: [0, 1, 0],
                worldNormal: [0, 1, 0],
              },
            },
            focus: {
              enabled: true,
              cameraPosition: [0, 1.5, 2],
              target: [0, 1, 0],
              transitionPreset: "smooth_orbit",
              durationMs: 1200,
              easingId: "smooth",
            },
            action: {
              type: "show_panel",
              title: "",
              body: "",
              url: "",
              variantColorId: null,
              variantMaterialId: null,
              tourStepId: null,
            },
            markerPosition: [0, 1, 0],
            cameraPosition: [0, 1.5, 2],
            target: [0, 1, 0],
            title: "Detail A",
            description: "Hotspot one",
            iconType: "info",
            actionType: "show_text",
            visibilityRule: "always",
          },
        ],
        tour: {
          enabled: true,
          autoPlay: false,
          loopMode: "none",
          steps: [
            {
              localId: "ts-local-1",
              order: 0,
              title: "Front View",
              description: "Front angle",
              cameraPosition: [0, 1, 3],
              cameraTarget: [0, 0, 0],
              transitionPreset: "smooth_orbit",
              duration: 2000,
              dwellDuration: 3000,
            },
            {
              localId: "ts-local-2",
              order: 1,
              title: "Side View",
              description: "",
              cameraPosition: [3, 1, 0],
              cameraTarget: [0, 0, 0],
              transitionPreset: "fly_in",
              duration: 1500,
              dwellDuration: 0,
            },
          ],
        },
      },
    },
  });

  try {
    const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 200);

    // TourStep table must be populated
    const tourSteps = await prisma.tourStep.findMany({
      where: { productId },
      orderBy: { order: "asc" },
    });
    assert.equal(tourSteps.length, 2, "two TourStep rows expected");
    assert.equal(tourSteps[0].title, "Front View");
    assert.equal(tourSteps[0].transitionPreset, "smooth_orbit");
    assert.equal(tourSteps[0].dwellDuration, 3000);
    assert.deepEqual(tourSteps[0].cameraPosition, [0, 1, 3]);
    assert.deepEqual(tourSteps[0].target, [0, 0, 0]);
    assert.equal(tourSteps[1].title, "Side View");
    assert.equal(tourSteps[1].transitionPreset, "fly_in");
    assert.equal(tourSteps[1].dwellDuration, 0);

    // Hotspot table must be populated
    const hotspots = await prisma.hotspot.findMany({ where: { productId } });
    assert.equal(hotspots.length, 1, "one Hotspot row expected");
    assert.equal(hotspots[0].title, "Detail A");
    assert.deepEqual(hotspots[0].markerPosition, [0, 1, 0]);
    assert.deepEqual(hotspots[0].cameraPosition, [0, 1.5, 2]);
    assert.deepEqual(hotspots[0].target, [0, 1, 0]);

    const publishedConfig = await prisma.productPublishedConfig.findUnique({ where: { productId } });
    const publishedHotspot = publishedConfig.configSnapshot.hotspots[0];
    assert.deepEqual(publishedConfig.configSnapshot.hotspotNavigation, { enabled: true, showNumbers: true });
    assert.equal(publishedHotspot.action.type, "show_panel");
    assert.equal(publishedHotspot.marker.anchor.type, "mesh_surface");
    assert.deepEqual(publishedHotspot.focus.cameraPosition, [0, 1.5, 2]);

    const publicResponse = await fetch(`${apiBaseUrl}/products/${productId}/config`);
    const publicBody = await publicResponse.json();
    assert.equal(publicResponse.status, 200);
    assert.deepEqual(publicBody.hotspotNavigation, { enabled: true, showNumbers: true });
    assert.equal(publicBody.hotspots[0].action.type, "show_panel");
    assert.equal(publicBody.hotspots[0].marker.anchor.type, "mesh_surface");
  } finally {
    await prisma.tourStep.deleteMany({ where: { productId } });
    await prisma.hotspot.deleteMany({ where: { productId } });
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("POST /:id/publish persists hotspot displayOrder matching the draft's authored order", async () => {
  const productId = `publish-hotspot-order-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model-order.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Hotspot Order Product", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      previewToken: randomUUID(),
      configSnapshot: {
        name: "Hotspot Order Product",
        slug: "hotspot-order-product",
        modelAssetId: asset.id,
        introConfig: REQUIRED_INTRO_ANIMATION,
        hotspots: [
          { localId: "hs-b", title: "Second Authored", markerPosition: [1, 1, 0] },
          { localId: "hs-a", title: "First Authored", markerPosition: [0, 1, 0] },
        ],
      },
    },
  });

  try {
    const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 200);

    const hotspots = await prisma.hotspot.findMany({
      where: { productId },
      orderBy: { displayOrder: "asc" },
    });
    assert.equal(hotspots.length, 2, "two Hotspot rows expected");
    assert.equal(hotspots[0].title, "Second Authored");
    assert.equal(hotspots[0].displayOrder, 0);
    assert.equal(hotspots[1].title, "First Authored");
    assert.equal(hotspots[1].displayOrder, 1);
  } finally {
    await prisma.hotspot.deleteMany({ where: { productId } });
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("POST /:id/duplicate creates new DRAFT product with cloned config", async () => {
  const productId = `dup-source-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Original", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Original", slug: "original", floorConfig: { color: "#ffffff" } },
      previewToken: randomUUID(),
    },
  });

  let newId;
  try {
    const { response, body } = await adminRequest(`/${productId}/duplicate`, {
      method: "POST",
      body: JSON.stringify({ name: "Original Copy" }),
    });
    assert.equal(response.status, 201);
    assert.equal(body.name, "Original Copy");
    assert.equal(body.status, "DRAFT");
    newId = body.id;

    const newDraft = await prisma.productDraft.findUnique({ where: { productId: newId } });
    assert.ok(newDraft, "new product must have a draft");
    assert.equal(newDraft.configSnapshot.name, "Original Copy");
    assert.equal(newDraft.configSnapshot.floorConfig?.color, "#ffffff");
    assert.equal(newDraft.configSnapshot.slug, undefined);
  } finally {
    if (newId) {
      await prisma.productDraft.deleteMany({ where: { productId: newId } });
      await prisma.product.delete({ where: { id: newId } });
    }
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

// ── P7-T5: variant publish + validate ────────────────────────────────────────

test("POST /:id/publish syncs colors/materials to DB and writes defaultColorId to Product", async () => {
  const productId = `publish-variants-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model-variants.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  await prisma.product.create({
    data: { id: productId, name: "Variant Product", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      previewToken: randomUUID(),
      configSnapshot: {
        name: "Variant Product",
        slug: "variant-product",
        modelAssetId: asset.id,
        introConfig: REQUIRED_INTRO_ANIMATION,
        colors: [
          { id: "color-aaa11111", label: "Midnight Blue", value: "#191970", preserveOriginal: false, targetMaterialNames: ["Body"] },
          { id: "color-bbb22222", label: "Ivory", value: "#fffff0", preserveOriginal: false, targetMaterialNames: ["Body"] },
        ],
        materials: [
          { id: "mat-ccc33333", label: "Matte", roughness: 0.9, metalness: 0.0, preserveOriginal: false, targetMaterialNames: ["Body"] },
        ],
        defaultColorId: "color-aaa11111",
        defaultMaterialId: "mat-ccc33333",
      },
    },
  });

  try {
    const { response, body } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.equal(body.status, "PUBLISHED");

    // ProductColor rows must exist with draft IDs
    const colors = await prisma.productColor.findMany({ where: { productId }, orderBy: { label: "asc" } });
    assert.equal(colors.length, 2, "two ProductColor rows expected");
    const ivory = colors.find((c) => c.id === "color-bbb22222");
    assert.ok(ivory, "Ivory color row must use draft id");
    assert.equal(ivory.label, "Ivory");
    assert.equal(ivory.value, "#fffff0");

    // ProductMaterial rows
    const materials = await prisma.productMaterial.findMany({ where: { productId } });
    assert.equal(materials.length, 1, "one ProductMaterial row expected");
    assert.equal(materials[0].id, "mat-ccc33333");
    assert.equal(materials[0].label, "Matte");
    assert.equal(materials[0].roughness, 0.9);

    // Product.defaultColorId must be set
    const product = await prisma.product.findUnique({ where: { id: productId } });
    assert.equal(product.defaultColorId, "color-aaa11111");
    assert.equal(product.defaultMaterialId, "mat-ccc33333");
  } finally {
    await prisma.productColor.deleteMany({ where: { productId } });
    await prisma.productMaterial.deleteMany({ where: { productId } });
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("POST /:id/publish treats original color as virtual and avoids duplicate ProductColor ids", async () => {
  const productIds = [
    `publish-original-a-${randomUUID().slice(0, 8)}`,
    `publish-original-b-${randomUUID().slice(0, 8)}`,
  ];
  const legacyProductId = `publish-original-legacy-${randomUUID().slice(0, 8)}`;
  const assets = [];

  try {
    await prisma.productColor.deleteMany({ where: { id: "original" } });
    await prisma.product.create({
      data: { id: legacyProductId, name: "Legacy Original", modelUrl: "" },
    });
    await prisma.productColor.create({
      data: {
        id: "original",
        productId: legacyProductId,
        label: "Original",
        preserveOriginal: true,
      },
    });

    for (const productId of productIds) {
      const asset = await prisma.asset.create({
        data: {
          id: randomUUID(),
          key: `products/${productId}/model-original.glb`,
          kind: "MODEL",
          status: "READY",
        },
      });
      assets.push(asset);

      await prisma.product.create({
        data: { id: productId, name: `Original ${productId}`, modelUrl: asset.key, modelAssetId: asset.id },
      });
      await prisma.productDraft.create({
        data: {
          id: randomUUID(),
          productId,
          previewToken: randomUUID(),
          configSnapshot: {
            name: `Original ${productId}`,
            slug: productId,
            modelAssetId: asset.id,
            introConfig: REQUIRED_INTRO_ANIMATION,
            colors: [
              { id: "original", label: "Original", value: null, preserveOriginal: true, targetMaterialNames: [] },
            ],
            materials: [],
            defaultColorId: "original",
            defaultMaterialId: null,
          },
        },
      });

      const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
      assert.equal(response.status, 200);
    }

    const originalRows = await prisma.productColor.findMany({
      where: { id: "original" },
    });
    assert.equal(originalRows.length, 0, "virtual original color should not be persisted as ProductColor");
    for (const productId of productIds) {
      const product = await prisma.product.findUnique({ where: { id: productId } });
      assert.equal(product.defaultColorId, "original");
    }
  } finally {
    await prisma.productColor.deleteMany({ where: { id: "original" } });
    await prisma.productColor.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.productMaterial.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.productPublishedConfig.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.productDraft.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.product.deleteMany({ where: { id: legacyProductId } });
    for (const asset of assets) {
      await prisma.asset.delete({ where: { id: asset.id } }).catch(() => {});
    }
  }
});

test("POST /:id/publish re-publish is idempotent — replaces color/material rows", async () => {
  const productId = `publish-repub-${randomUUID().slice(0, 8)}`;

  const asset = await prisma.asset.create({
    data: {
      id: randomUUID(),
      key: `products/${productId}/model-repub.glb`,
      kind: "MODEL",
      status: "READY",
    },
  });

  const baseSnapshot = {
    name: "Repub Product",
    slug: "repub-product",
    modelAssetId: asset.id,
    introConfig: REQUIRED_INTRO_ANIMATION,
    colors: [{ id: "color-orig1111", label: "Original", value: "#aaaaaa", preserveOriginal: false, targetMaterialNames: ["Body"] }],
    materials: [],
    defaultColorId: "color-orig1111",
    defaultMaterialId: null,
  };

  await prisma.product.create({
    data: { id: productId, name: "Repub Product", modelUrl: asset.key, modelAssetId: asset.id },
  });
  await prisma.productDraft.create({
    data: { id: randomUUID(), productId, previewToken: randomUUID(), configSnapshot: baseSnapshot },
  });

  try {
    // First publish
    await adminRequest(`/${productId}/publish`, { method: "POST" });

    // Update draft with different colors
    await prisma.productDraft.update({
      where: { productId },
      data: {
        configSnapshot: {
          ...baseSnapshot,
          colors: [{ id: "color-new22222", label: "Replaced", value: "#bbbbbb", preserveOriginal: false, targetMaterialNames: ["Body"] }],
          defaultColorId: "color-new22222",
        },
      },
    });

    // Second publish
    const { response } = await adminRequest(`/${productId}/publish`, { method: "POST" });
    assert.equal(response.status, 200);

    const colors = await prisma.productColor.findMany({ where: { productId } });
    assert.equal(colors.length, 1, "only the replaced color should remain");
    assert.equal(colors[0].id, "color-new22222");
    assert.equal(colors[0].label, "Replaced");

    const product = await prisma.product.findUnique({ where: { id: productId } });
    assert.equal(product.defaultColorId, "color-new22222");
  } finally {
    await prisma.productColor.deleteMany({ where: { productId } });
    await prisma.productMaterial.deleteMany({ where: { productId } });
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
    await prisma.asset.delete({ where: { id: asset.id } });
  }
});

test("POST /:id/validate returns COLOR_MISSING_LABEL when color label is empty", async () => {
  const productId = `val-color-label-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Color Label Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Color Label Test", slug: "color-label-test",
        colors: [{ id: "color-x", label: "", value: "#ff0000", preserveOriginal: false }],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "COLOR_MISSING_LABEL"), "expected COLOR_MISSING_LABEL");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns COLOR_INVALID_HEX when color value is not a valid hex", async () => {
  const productId = `val-color-hex-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Color Hex Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Color Hex Test", slug: "color-hex-test",
        colors: [{ id: "color-y", label: "Bad Hex", value: "not-a-hex", preserveOriginal: false }],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "COLOR_INVALID_HEX"), "expected COLOR_INVALID_HEX");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns COLOR_DUPLICATE_ID when two colors share an id", async () => {
  const productId = `val-color-dup-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Color Dup Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Color Dup Test", slug: "color-dup-test",
        colors: [
          { id: "color-same", label: "Red", value: "#ff0000", preserveOriginal: false },
          { id: "color-same", label: "Blue", value: "#0000ff", preserveOriginal: false },
        ],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "COLOR_DUPLICATE_ID"), "expected COLOR_DUPLICATE_ID");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns COLOR_INVALID_DEFAULT when defaultColorId does not reference any color", async () => {
  const productId = `val-color-default-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Color Default Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Color Default Test", slug: "color-default-test",
        colors: [{ id: "color-real", label: "Real", value: "#aabbcc", preserveOriginal: false }],
        defaultColorId: "color-ghost",
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "COLOR_INVALID_DEFAULT"), "expected COLOR_INVALID_DEFAULT");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns MATERIAL_MISSING_LABEL when material label is empty", async () => {
  const productId = `val-mat-label-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Mat Label Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Mat Label Test", slug: "mat-label-test",
        materials: [{ id: "mat-z", label: "", roughness: 0.5, metalness: 0, preserveOriginal: false }],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "MATERIAL_MISSING_LABEL"), "expected MATERIAL_MISSING_LABEL");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns MATERIAL_INVALID_VALUE when roughness is out of range", async () => {
  const productId = `val-mat-val-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Mat Value Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Mat Value Test", slug: "mat-value-test",
        materials: [{ id: "mat-w", label: "Bad Roughness", roughness: 1.5, metalness: 0, preserveOriginal: false }],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "MATERIAL_INVALID_VALUE"), "expected MATERIAL_INVALID_VALUE");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns MATERIAL_DUPLICATE_ID when two materials share an id", async () => {
  const productId = `val-mat-dup-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Mat Dup Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Mat Dup Test", slug: "mat-dup-test",
        materials: [
          { id: "mat-same", label: "Matte", roughness: 0.8, metalness: 0, preserveOriginal: false },
          { id: "mat-same", label: "Shiny", roughness: 0.1, metalness: 0.9, preserveOriginal: false },
        ],
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "MATERIAL_DUPLICATE_ID"), "expected MATERIAL_DUPLICATE_ID");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("POST /:id/validate returns MATERIAL_INVALID_DEFAULT when defaultMaterialId does not reference any material", async () => {
  const productId = `val-mat-default-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Mat Default Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(), productId, previewToken: randomUUID(),
      configSnapshot: {
        name: "Mat Default Test", slug: "mat-default-test",
        materials: [{ id: "mat-real", label: "Real Mat", roughness: 0.5, metalness: 0, preserveOriginal: false }],
        defaultMaterialId: "mat-ghost",
      },
    },
  });
  try {
    const { response, body } = await adminRequest(`/${productId}/validate`, { method: "POST" });
    assert.equal(response.status, 200);
    assert.ok(body.errors.some((e) => e.code === "MATERIAL_INVALID_DEFAULT"), "expected MATERIAL_INVALID_DEFAULT");
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
});

test("guided-tour migration rolls back failed validation and never mutates the published snapshot", async () => {
  const productId = `tour-migration-${randomUUID().slice(0, 8)}`;
  const source = {
    name: "Migration",
    slug: `migration-${productId}`,
    hotspots: [{
      localId: "hs-1",
      title: "Hotspot",
      marker: { position: [0, 0, 0] },
      focus: { enabled: true, cameraPosition: [0, 1, 2], target: [0, 0, 0] },
    }],
    tour: { enabled: true, steps: [{
      localId: "ts-1",
      hotspotId: "hs-1",
      title: "Step",
      cameraPosition: [1, 2, 3],
      cameraTarget: [0, 1, 0],
      duration: 1200,
    }] },
  };
  await prisma.product.create({ data: { id: productId, name: "Migration", modelUrl: "" } });
  await prisma.productDraft.create({ data: { productId, previewToken: randomUUID(), configSnapshot: source } });
  await prisma.productPublishedConfig.create({ data: { productId, configSnapshot: { marker: "published-before" } } });

  try {
    await assert.rejects(
      applyProductGuidedTourMigration(productId, {
        confirmProductId: productId,
        validateDraft: async () => ({ valid: false, errors: [{ code: "FORCED_FAILURE" }] }),
      }, prisma),
      /FORCED_FAILURE/,
    );
    const afterFailure = await prisma.productDraft.findUniqueOrThrow({ where: { productId } });
    assert.deepEqual(afterFailure.configSnapshot, source);

    const applied = await applyProductGuidedTourMigration(productId, {
      confirmProductId: productId,
      validateDraft: async () => ({ valid: true, errors: [], warnings: [] }),
    }, prisma);
    assert.equal(applied.status, "applied");
    const draft = await prisma.productDraft.findUniqueOrThrow({ where: { productId } });
    assert.equal(draft.configSnapshot.hotspotNavigation.enabled, true);
    assert.deepEqual(draft.configSnapshot.tour, source.tour);
    const published = await prisma.productPublishedConfig.findUniqueOrThrow({ where: { productId } });
    assert.deepEqual(published.configSnapshot, { marker: "published-before" });
  } finally {
    await prisma.product.delete({ where: { id: productId } });
  }
});

// ── end P7-T5 ─────────────────────────────────────────────────────────────────
