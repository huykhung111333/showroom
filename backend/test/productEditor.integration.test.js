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
  assert.deepEqual(draft.configSnapshot, { name: "Test Chair" });

  await prisma.productDraft.deleteMany({ where: { productId: body.id } });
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

test("GET /:id/editor returns product, draft, checklist", async () => {
  const productId = `editor-test-${randomUUID().slice(0, 8)}`;
  await prisma.product.create({ data: { id: productId, name: "Editor Test", modelUrl: "" } });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId,
      configSnapshot: { name: "Editor Test", slug: "editor-test" },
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
    assert.equal(body.publishedConfig, null);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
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
      body: JSON.stringify({ config: { name: "New Name", slug: "new-slug" } }),
    });
    assert.equal(response.status, 200);
    assert.ok(body.updatedAt);

    const draft = await prisma.productDraft.findUnique({ where: { productId } });
    assert.equal(draft.configSnapshot.name, "New Name");
    assert.equal(draft.configSnapshot.slug, "new-slug");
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
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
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
      configSnapshot: { name: "Edited After Publish" },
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

// ── end T2 ───────────────────────────────────────────────────────────────────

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
        hotspots: [
          {
            localId: "hs-local-1",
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
    assert.deepEqual(tourSteps[0].cameraPosition, [0, 1, 3]);
    assert.deepEqual(tourSteps[0].target, [0, 0, 0]);
    assert.equal(tourSteps[1].title, "Side View");
    assert.equal(tourSteps[1].transitionPreset, "fly_in");

    // Hotspot table must be populated
    const hotspots = await prisma.hotspot.findMany({ where: { productId } });
    assert.equal(hotspots.length, 1, "one Hotspot row expected");
    assert.equal(hotspots[0].title, "Detail A");
    assert.deepEqual(hotspots[0].markerPosition, [0, 1, 0]);
  } finally {
    await prisma.tourStep.deleteMany({ where: { productId } });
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
