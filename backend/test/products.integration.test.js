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
let baseUrl;
let apiBaseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
  baseUrl = `${apiBaseUrl}/products`;
});

after(async () => {
  await shutdownServer(server);
});

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();

  return { response, body };
}

async function adminRequest(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}/admin/products${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();

  return { response, body };
}

function adminHeaders(headers = {}) {
  return {
    "x-admin-api-key": process.env.ADMIN_API_KEY,
    ...headers,
  };
}

test("returns the seeded product config", async () => {
  const { response, body } = await request("/chair/config");

  assert.equal(response.status, 200);
  assert.equal(body.id, "chair");
  assert.equal(body.modelUrl, "http://cdn.example/storage/models/product.glb");
  assert.equal(body.hotspots.length, 3);
  assert.equal(body.tourSteps.length, 3);
  assert.equal(body.colors.length, 3);
  assert.equal(body.materials.length, 4);
});

test("returns multiple seeded products with distinct configs", async () => {
  const productsResult = await request("");
  const tableResult = await request("/table/config");

  assert.equal(productsResult.response.status, 200);
  assert.ok(productsResult.body.data.some((product) => product.id === "chair"));
  assert.ok(
    productsResult.body.data.some(
      (product) =>
        product.id === "table" &&
        product.name === "Display Table" &&
        product.description &&
        product.modelUrl === "http://cdn.example/storage/models/table.glb",
    ),
  );
  assert.equal(tableResult.response.status, 200);
  assert.equal(tableResult.body.modelUrl, "http://cdn.example/storage/models/table.glb");
  assert.equal(tableResult.body.defaultColorId, "table-natural");
  assert.equal(tableResult.body.hotspots[0].id, "table-overview");
});

test("public product detail serializes gallery images from published config", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `detail-gallery-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const imageAsset = await prisma.asset.create({
    data: { key: `images/${productId}.png`, kind: "IMAGE", status: "READY" },
  });

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Detail Gallery Product",
        description: "Detail description",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    await prisma.productPublishedConfig.create({
      data: {
        productId,
        configSnapshot: {
          gallery: [{
            id: "gallery-hero",
            assetId: imageAsset.id,
            title: "Hero image",
            description: "Gallery description",
            altText: "Hero alt",
          }],
        },
      },
    });

    const result = await request(`/${productId}`);
    assert.equal(result.response.status, 200);
    assert.equal(result.body.description, "Detail description");
    assert.equal(result.body.gallery.length, 1);
    assert.equal(result.body.gallery[0].assetId, imageAsset.id);
    assert.equal(result.body.gallery[0].url, `http://cdn.example/storage/${imageAsset.key}`);
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, imageAsset.id] } } });
  }
});

test("public list prefers dedicated thumbnail asset when available", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `thumbnail-asset-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const thumbnailAsset = await prisma.asset.create({
    data: { key: `images/${productId}-thumb.png`, kind: "IMAGE", status: "READY" },
  });
  const galleryAsset = await prisma.asset.create({
    data: { key: `images/${productId}-gallery.png`, kind: "IMAGE", status: "READY" },
  });

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Thumbnail Asset Product",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        thumbnailAssetId: thumbnailAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
        catalogMetadata: {
          category: "Furniture / Lounge",
          material: "Walnut and leather",
          variantCount: 4,
          views: 1284,
          saves: 84,
          popularity: 12,
          updatedAt: "2026-08-30T08:20:00.000Z",
        },
      },
    });
    await prisma.productPublishedConfig.create({
      data: {
        productId,
        configSnapshot: {
          gallery: [{ id: "gallery-1", assetId: galleryAsset.id, title: "Gallery image" }],
        },
      },
    });

    const result = await request("");
    assert.equal(result.response.status, 200);
    const product = result.body.data.find((item) => item.id === productId);
    assert.equal(product.thumbnailUrl, `http://cdn.example/storage/${thumbnailAsset.key}`);
    assert.deepEqual(product.catalogMetadata, {
      category: "Furniture / Lounge",
      material: "Walnut and leather",
      variantCount: 4,
      views: 1284,
      saves: 84,
      popularity: 12,
      updatedAt: "2026-08-30T08:20:00.000Z",
    });
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({
      where: { id: { in: [modelAsset.id, thumbnailAsset.id, galleryAsset.id] } },
    });
  }
});

test("public list falls back to the first gallery image when no thumbnail asset is set", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `thumbnail-gallery-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const firstGalleryAsset = await prisma.asset.create({
    data: { key: `images/${productId}-first.png`, kind: "IMAGE", status: "READY" },
  });
  const secondGalleryAsset = await prisma.asset.create({
    data: { key: `images/${productId}-second.png`, kind: "IMAGE", status: "READY" },
  });

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Gallery Fallback Product",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    await prisma.productPublishedConfig.create({
      data: {
        productId,
        configSnapshot: {
          gallery: [
            { id: "gallery-1", assetId: firstGalleryAsset.id, title: "First image" },
            { id: "gallery-2", assetId: secondGalleryAsset.id, title: "Second image" },
          ],
        },
      },
    });

    const listResult = await request("");
    assert.equal(listResult.response.status, 200);
    const listProduct = listResult.body.data.find((item) => item.id === productId);
    assert.equal(listProduct.thumbnailUrl, `http://cdn.example/storage/${firstGalleryAsset.key}`);

    const detailResult = await request(`/${productId}`);
    assert.equal(detailResult.response.status, 200);
    assert.equal(detailResult.body.thumbnailUrl, `http://cdn.example/storage/${firstGalleryAsset.key}`);
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({
      where: { id: { in: [modelAsset.id, firstGalleryAsset.id, secondGalleryAsset.id] } },
    });
  }
});

test("public list keeps thumbnailUrl null when neither thumbnail asset nor gallery exists", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `thumbnail-empty-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Empty Thumbnail Product",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });

    const result = await request("");
    assert.equal(result.response.status, 200);
    const product = result.body.data.find((item) => item.id === productId);
    assert.equal(product.thumbnailUrl, null);
  } finally {
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({ where: { id: modelAsset.id } });
  }
});

test("preserves existing seeded products as published after lifecycle migration", async () => {
  const result = await adminRequest("", { headers: adminHeaders() });

  assert.equal(result.response.status, 200);
  for (const productId of ["chair", "table"]) {
    const product = result.body.data.find((item) => item.id === productId);
    assert.equal(product.status, "PUBLISHED");
    assert.ok(product.publishedAt);
  }
});

test("public list falls back to the generated MODEL preview and reports its origin", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `thumbnail-auto-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY", contentSha256: "a".repeat(64) },
  });
  const previewAsset = await prisma.asset.create({
    data: { key: `public/previews/v2/${productId}.webp`, kind: "IMAGE", status: "READY" },
  });

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Generated Preview Product",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    await prisma.assetPreviewJob.create({
      data: {
        sourceAssetId: modelAsset.id,
        sourceKind: "MODEL",
        status: "READY",
        mode: "AUTO",
        generation: 1,
        sourceFingerprint: "a".repeat(64),
        rendererVersion: "preview-v2",
        outputImageAssetId: previewAsset.id,
        completedAt: new Date(),
      },
    });

    const result = await request("");
    assert.equal(result.response.status, 200);
    const product = result.body.data.find((item) => item.id === productId);
    assert.equal(product.thumbnailUrl, `http://cdn.example/storage/${previewAsset.key}`);
    assert.deepEqual(product.visual, {
      url: `http://cdn.example/storage/${previewAsset.key}`,
      origin: "ASSET_PREVIEW",
      status: "READY",
      isAutoGenerated: true,
      generatedAt: product.visual.generatedAt,
      stale: false,
    });
    assert.ok(product.visual.generatedAt);
  } finally {
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: modelAsset.id } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, previewAsset.id] } } });
  }
});

test("filters the paginated admin product list to records without a preview image", async () => {
  const suffix = randomUUID().slice(0, 8);
  const missingId = `admin-missing-preview-${suffix}`;
  const readyId = `admin-ready-preview-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${missingId}.glb`, kind: "MODEL", status: "READY" },
  });
  const thumbnailAsset = await prisma.asset.create({
    data: { key: `images/${readyId}.png`, kind: "IMAGE", status: "READY" },
  });

  try {
    await prisma.product.createMany({
      data: [
        { id: missingId, name: "Missing preview", modelUrl: modelAsset.key, modelAssetId: modelAsset.id, status: "DRAFT" },
        { id: readyId, name: "Ready preview", modelUrl: modelAsset.key, modelAssetId: modelAsset.id, thumbnailAssetId: thumbnailAsset.id, status: "DRAFT" },
      ],
    });

    const result = await adminRequest("?limit=100&missingPreview=true", { headers: adminHeaders() });

    assert.equal(result.response.status, 200);
    assert.ok(result.body.data.some((product) => product.id === missingId));
    assert.equal(result.body.data.some((product) => product.id === readyId), false);
  } finally {
    await prisma.product.deleteMany({ where: { id: { in: [missingId, readyId] } } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, thumbnailAsset.id] } } });
  }
});

test("applies public list pagination and clamps limit", async () => {
  const suffix = randomUUID();
  const createdIds = Array.from({ length: 105 }, (_, index) => `page-${suffix}-${index}`);

  try {
    await prisma.product.createMany({
      data: createdIds.map((id) => ({
        id,
        name: `Pagination Product ${id}`,
        modelUrl: "models/product.glb",
        status: "PUBLISHED",
        publishedAt: new Date(),
      })),
    });

    const firstPage = await request("?limit=2");
    assert.equal(firstPage.response.status, 200);
    assert.equal(firstPage.body.data.length, 2);
    assert.ok(firstPage.body.total >= 105);

    let result = await request("?limit=1&offset=1");
    assert.equal(result.response.status, 200);
    assert.equal(result.body.data.length, 1);
    assert.equal(result.body.data[0].id, firstPage.body.data[1].id);

    result = await request("?limit=500");
    assert.equal(result.response.status, 200);
    assert.equal(result.body.data.length, 100);
    assert.equal(result.body.limit, 100);
  } finally {
    await prisma.product.deleteMany({
      where: { id: { in: createdIds } },
    });
  }
});

test("requires an admin API key for admin read endpoints", async () => {
  let result = await adminRequest("");
  assert.equal(result.response.status, 401);
  assert.equal(result.body.message, "Unauthorized");
  assert.ok(result.body.requestId);
  assert.equal(result.response.headers.get("x-request-id"), result.body.requestId);

  result = await adminRequest("/chair/config");
  assert.equal(result.response.status, 401);

  result = await adminRequest("/chair/config", {
    headers: { "x-admin-api-key": "wrong-key" },
  });
  assert.equal(result.response.status, 401);

  result = await adminRequest("/chair/config", { headers: adminHeaders() });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.id, "chair");
  assert.equal(result.body.status, "PUBLISHED");
});

test("rejects mutation requests without a valid admin API key", async () => {
  const result = await request("", {
    method: "POST",
    body: JSON.stringify({
      id: `unauthorized-${randomUUID()}`,
      name: "Unauthorized Product",
      modelUrl: "models/product.glb",
    }),
  });

  assert.equal(result.response.status, 401);
  assert.equal(result.body.message, "Unauthorized");
  assert.ok(result.body.requestId);
});

test("rejects malformed mutation payloads before they reach the database", async () => {
  const productId = `validation-${randomUUID()}`;
  let result = await request("", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      id: productId,
      name: "Bad Product",
      modelUrl: "../models/product.glb",
    }),
  });

  assert.equal(result.response.status, 400);
  assert.equal(result.body.message, "Invalid request body");

  result = await request("/chair/hotspots", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      title: "Bad hotspot",
      description: "Wrong vector length",
      markerPosition: [0, 1],
      cameraPosition: [0, 1, 2],
      target: [0, 1, 0],
    }),
  });

  assert.equal(result.response.status, 400);

  result = await request("/chair/colors", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      label: "Bad color",
      value: "not-a-hex",
    }),
  });

  assert.equal(result.response.status, 400);

  result = await request("/chair/tour-steps", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      order: 99,
      title: "Negative duration",
      description: "Should fail",
      cameraPosition: [0, 1, 2],
      target: [0, 1, 0],
      duration: -1,
    }),
  });

  assert.equal(result.response.status, 400);
});

test("validates ownership and supports nested CRUD with cascade delete", async () => {
  const suffix = randomUUID();
  const productId = `test-${suffix}`;
  const hotspotId = `hotspot-${suffix}`;
  const colorId = `color-${suffix}`;

  try {
    let result = await request("", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        id: productId,
        name: "Integration Product",
        modelUrl: "models/product.glb",
      }),
    });
    assert.equal(result.response.status, 201);

    result = await request(`/${productId}/hotspots`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        id: hotspotId,
        title: "Test hotspot",
        description: "Integration test",
        markerPosition: [0, 1, 0],
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
      }),
    });
    assert.equal(result.response.status, 201);

    result = await request(`/${productId}/tour-steps`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        order: 0,
        hotspotId: "overview",
        title: "Wrong hotspot",
        description: "Must fail",
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
        duration: 1.2,
      }),
    });
    assert.equal(result.response.status, 400);

    result = await request(`/${productId}/colors`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ id: colorId, label: "Blue", value: "#00f" }),
    });
    assert.equal(result.response.status, 201);

    result = await request(`/${productId}/colors/${colorId}`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({ label: "Ocean Blue" }),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.label, "Ocean Blue");
  } finally {
    await request(`/${productId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  }

  const result = await request(`/${productId}/config`);
  assert.equal(result.response.status, 404);
});

test("returns 409 for duplicate tour step order within the same product", async () => {
  const result = await request("/chair/tour-steps", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      order: 0,
      title: "Duplicate order",
      description: "Should conflict",
      cameraPosition: [0, 1, 2],
      target: [0, 1, 0],
      duration: 1.2,
    }),
  });

  assert.equal(result.response.status, 409);
  assert.equal(result.body.message, "A record with this value already exists");
});

test("applies pagination to nested public config lists", async () => {
  const result = await request("/chair/hotspots?limit=1&offset=1");

  assert.equal(result.response.status, 200);
  assert.equal(result.body.length, 1);
  assert.equal(result.body[0].id, "finish");
});

test("supports admin create and replace-config flows", async () => {
  const productId = `admin-${randomUUID()}`;

  try {
    let result = await request("/with-config", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        id: productId,
        name: "Admin Product",
        description: "Created from admin flow",
        modelUrl: "models/table.glb",
        defaultColorId: "admin-color",
        defaultMaterialId: "admin-material",
        colors: [
          {
            id: "admin-color",
            label: "Admin Color",
            value: "#123456",
          },
        ],
        materials: [
          {
            id: "admin-material",
            label: "Admin Material",
            roughness: 0.4,
            metalness: 0.2,
          },
        ],
        hotspots: [
          {
            id: "admin-hotspot",
            title: "Admin Hotspot",
            description: "Created in one request",
            markerPosition: [0, 1, 0],
            cameraPosition: [0, 1, 2],
            target: [0, 1, 0],
          },
        ],
        tourSteps: [
          {
            id: "admin-step",
            order: 0,
            hotspotId: "admin-hotspot",
            title: "Admin Step",
            description: "Created in one request",
            cameraPosition: [0, 1, 2],
            target: [0, 1, 0],
            duration: 1.2,
          },
        ],
      }),
    });

    assert.equal(result.response.status, 201);
    assert.equal(result.body.id, productId);
    assert.equal(result.body.colors[0].id, "admin-color");

    result = await request(`/${productId}/config`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({
        name: "Updated Admin Product",
        modelUrl: "models/product.glb",
        colors: [
          {
            id: "admin-color-2",
            label: "Updated Color",
            value: "#abcdef",
          },
        ],
        materials: [
          {
            id: "admin-material-2",
            label: "Updated Material",
            roughness: 0.6,
            metalness: 0.1,
          },
        ],
        hotspots: [
          {
            id: "admin-hotspot-2",
            title: "Updated Hotspot",
            description: "Replaced",
            markerPosition: [0, 1.1, 0],
            cameraPosition: [0, 1.1, 2],
            target: [0, 1.1, 0],
          },
        ],
        tourSteps: [
          {
            id: "admin-step-2",
            order: 0,
            hotspotId: "admin-hotspot-2",
            title: "Updated Step",
            description: "Replaced",
            cameraPosition: [0, 1.1, 2],
            target: [0, 1.1, 0],
            duration: 1.3,
          },
        ],
        defaultColorId: "admin-color-2",
        defaultMaterialId: "admin-material-2",
      }),
    });

    assert.equal(result.response.status, 200);
    assert.equal(result.body.name, "Updated Admin Product");
    assert.equal(result.body.defaultColorId, "admin-color-2");
    assert.equal(result.body.hotspots[0].id, "admin-hotspot-2");
    assert.equal(result.body.tourSteps[0].hotspotId, "admin-hotspot-2");
  } finally {
    await request(`/${productId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  }
});

test("publishes valid drafts and hides unpublished or archived products from public APIs", async () => {
  const productId = `lifecycle-${randomUUID()}`;

  try {
    let result = await request("/with-config", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify(createValidProductConfig(productId)),
    });
    assert.equal(result.response.status, 201);
    assert.equal(result.body.status, "DRAFT");
    assert.equal(result.body.publishedAt, null);

    result = await request(`/${productId}/config`);
    assert.equal(result.response.status, 404);
    assert.equal((await request(`/${productId}/hotspots`)).response.status, 404);

    result = await adminRequest(`/${productId}/publish`, {
      method: "PATCH",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.status, "PUBLISHED");
    assert.ok(result.body.publishedAt);

    result = await request(`/${productId}/config`);
    assert.equal(result.response.status, 200);

    result = await adminRequest(`/${productId}/unpublish`, {
      method: "PATCH",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.status, "DRAFT");
    assert.equal(result.body.publishedAt, null);
    assert.equal((await request(`/${productId}/config`)).response.status, 404);

    result = await adminRequest(`/${productId}/archive`, {
      method: "PATCH",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.status, "ARCHIVED");
    assert.equal(result.body.publishedAt, null);
    assert.equal((await request(`/${productId}`)).response.status, 404);

    const publicList = await request("");
    assert.equal(publicList.body.data.some((product) => product.id === productId), false);
  } finally {
    await request(`/${productId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  }
});

test("rejects publishing incomplete configs and cross-product hotspot references", async () => {
  const incompleteId = `incomplete-${randomUUID()}`;
  const invalidReferenceId = `invalid-reference-${randomUUID()}`;
  const invalidAssetId = `invalid-asset-${randomUUID()}`;

  try {
    await prisma.product.create({
      data: {
        id: incompleteId,
        name: "Incomplete Draft",
        modelUrl: "models/product.glb",
      },
    });

    let result = await adminRequest(`/${incompleteId}/publish`, {
      method: "PATCH",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /at least one color/);
    assert.ok(result.body.details.validationErrors.length >= 4);

    const config = createValidProductConfig(invalidReferenceId);
    await prisma.product.create({
      data: {
        id: config.id,
        name: config.name,
        modelUrl: config.modelUrl,
        defaultColorId: config.defaultColorId,
        defaultMaterialId: config.defaultMaterialId,
      },
    });
    await prisma.productColor.create({
      data: { ...config.colors[0], productId: invalidReferenceId },
    });
    await prisma.productMaterial.create({
      data: { ...config.materials[0], productId: invalidReferenceId },
    });
    await prisma.hotspot.create({
      data: { ...config.hotspots[0], productId: invalidReferenceId },
    });
    await prisma.tourStep.create({
      data: {
        ...config.tourSteps[0],
        hotspotId: "overview",
        productId: invalidReferenceId,
      },
    });

    result = await adminRequest(`/${invalidReferenceId}/publish`, {
      method: "PATCH",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /outside this product/);

    const invalidAssetConfig = createValidProductConfig(invalidAssetId);
    await prisma.product.create({
      data: {
        id: invalidAssetConfig.id,
        name: invalidAssetConfig.name,
        modelUrl: "https://example.com/model.glb",
        defaultColorId: invalidAssetConfig.defaultColorId,
        defaultMaterialId: invalidAssetConfig.defaultMaterialId,
        colors: {
          create: invalidAssetConfig.colors,
        },
        materials: {
          create: invalidAssetConfig.materials,
        },
        hotspots: {
          create: invalidAssetConfig.hotspots,
        },
        tourSteps: {
          create: invalidAssetConfig.tourSteps,
        },
      },
    });

    result = await adminRequest(`/${invalidAssetId}/publish`, {
      method: "PATCH",
      headers: adminHeaders(),
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.message, /must reference an asset record/);
  } finally {
    await prisma.product.deleteMany({
      where: { id: { in: [incompleteId, invalidReferenceId, invalidAssetId] } },
    });
  }
});

function createValidProductConfig(productId) {
  const colorId = `${productId}-color`;
  const materialId = `${productId}-material`;
  const hotspotId = `${productId}-hotspot`;

  return {
    id: productId,
    name: "Lifecycle Product",
    description: "Valid lifecycle test product",
    modelUrl: "models/product.glb",
    defaultColorId: colorId,
    defaultMaterialId: materialId,
    colors: [{ id: colorId, label: "Color", value: "#123456" }],
    materials: [
      { id: materialId, label: "Material", roughness: 0.5, metalness: 0.1 },
    ],
    hotspots: [
      {
        id: hotspotId,
        title: "Hotspot",
        description: "Lifecycle hotspot",
        markerPosition: [0, 1, 0],
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
      },
    ],
    tourSteps: [
      {
        id: `${productId}-step`,
        order: 0,
        hotspotId,
        title: "Tour step",
        description: "Lifecycle tour step",
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
        duration: 1,
      },
    ],
  };
}
