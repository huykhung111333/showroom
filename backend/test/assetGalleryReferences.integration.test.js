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

const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };

async function request(pathname, options = {}) {
  const response = await fetch(`${apiBaseUrl}${pathname}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...adminHeaders,
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();
  return { response, body };
}

async function createImageAsset(key) {
  return prisma.asset.create({ data: { key, kind: "IMAGE", status: "READY" } });
}

// This is the correctness gap Phase 2 closes: gallery images embedded as JSON
// (ProductPublishedConfig/ProductDraft.configSnapshot.gallery) have no Prisma
// relation to Asset, so before this fix neither the delete guard nor the
// Admin Assets page's referencedBy/Unreferenced filter knew about them —
// an asset still shown in a product's gallery could be hard-deleted with no
// warning, and would incorrectly show as "unreferenced".
test("asset referenced only by a product's published gallery cannot be deleted, and shows in referencedBy", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `gallery-ref-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const galleryAsset = await createImageAsset(`images/${productId}-gallery.png`);

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Gallery Ref Product",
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
          gallery: [{ id: "gallery-1", assetId: galleryAsset.id, title: "Gallery image" }],
        },
      },
    });

    const deleteResult = await request(`/admin/assets/${galleryAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "product-gallery-referenced asset must not be deletable");

    const getResult = await request(`/admin/assets/${galleryAsset.id}`);
    assert.equal(getResult.response.status, 200);
    const ref = getResult.body.referencedBy.find((r) => r.type === "PRODUCT_GALLERY");
    assert.ok(ref, "expected a PRODUCT_GALLERY entry in referencedBy");
    assert.equal(ref.id, productId);

    const listResult = await request("/admin/assets?kind=IMAGE");
    const listed = listResult.body.data.find((a) => a.id === galleryAsset.id);
    assert.ok(listed, "list endpoint still lists the asset");
    // T16: JSON-embedded gallery references resolve on the DETAIL endpoint
    // (asserted above via getResult.body.referencedBy), not on the list — the
    // list carries relational references only to avoid a full snapshot scan.
    assert.ok(!listed.referencedBy.some((r) => r.type === "PRODUCT_GALLERY"));
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, galleryAsset.id] } } });
  }
});

test("asset referenced only by a showroom's draft gallery cannot be deleted, and shows in referencedBy", async () => {
  const suffix = randomUUID().slice(0, 8);
  const galleryAsset = await createImageAsset(`images/showroom-gallery-${suffix}.png`);
  const showroom = await prisma.showroom.create({ data: { name: `Gallery Ref Showroom ${suffix}` } });

  try {
    await prisma.showroomDraft.create({
      data: {
        showroomId: showroom.id,
        configSnapshot: {
          gallery: [{ id: "gallery-1", assetId: galleryAsset.id, title: "Gallery image" }],
        },
      },
    });

    const deleteResult = await request(`/admin/assets/${galleryAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "showroom-gallery-referenced asset must not be deletable");

    const getResult = await request(`/admin/assets/${galleryAsset.id}`);
    const ref = getResult.body.referencedBy.find((r) => r.type === "SHOWROOM_GALLERY");
    assert.ok(ref, "expected a SHOWROOM_GALLERY entry in referencedBy");
    assert.equal(ref.id, showroom.id);
  } finally {
    await prisma.showroomDraft.deleteMany({ where: { showroomId: showroom.id } });
    await prisma.showroom.deleteMany({ where: { id: showroom.id } });
    await prisma.asset.deleteMany({ where: { id: galleryAsset.id } });
  }
});

// A draft (unpublished) thumbnailAssetId lives only in configSnapshot JSON —
// the real Prisma relation (Showroom.thumbnailAssetId/showroomThumbnails)
// only reflects the published state. Before this fix, buildExtraAssetReferenceMap
// scanned configSnapshot.gallery but never configSnapshot.thumbnailAssetId, so
// a captured-and-saved-but-not-yet-published thumbnail showed as unreferenced
// and could be hard-deleted out from under an in-progress draft.
test("asset referenced only by a showroom's draft thumbnailAssetId cannot be deleted, and shows in referencedBy", async () => {
  const suffix = randomUUID().slice(0, 8);
  const thumbAsset = await createImageAsset(`images/showroom-draft-thumb-${suffix}.png`);
  const showroom = await prisma.showroom.create({ data: { name: `Draft Thumb Showroom ${suffix}` } });

  try {
    await prisma.showroomDraft.create({
      data: {
        showroomId: showroom.id,
        configSnapshot: { thumbnailAssetId: thumbAsset.id },
      },
    });

    const deleteResult = await request(`/admin/assets/${thumbAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "showroom-draft-thumbnail-referenced asset must not be deletable");

    const getResult = await request(`/admin/assets/${thumbAsset.id}`);
    const ref = getResult.body.referencedBy.find((r) => r.type === "SHOWROOM_THUMBNAIL");
    assert.ok(ref, "expected a SHOWROOM_THUMBNAIL entry in referencedBy");
    assert.equal(ref.id, showroom.id);
  } finally {
    await prisma.showroomDraft.deleteMany({ where: { showroomId: showroom.id } });
    await prisma.showroom.deleteMany({ where: { id: showroom.id } });
    await prisma.asset.deleteMany({ where: { id: thumbAsset.id } });
  }
});

test("asset referenced only by a product's draft thumbnailAssetId cannot be deleted, and shows in referencedBy", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `draft-thumb-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const thumbAsset = await createImageAsset(`images/${productId}-thumb.png`);

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Draft Thumb Product",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        status: "DRAFT",
      },
    });
    await prisma.productDraft.create({
      data: {
        productId,
        configSnapshot: { thumbnailAssetId: thumbAsset.id },
      },
    });

    const deleteResult = await request(`/admin/assets/${thumbAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "product-draft-thumbnail-referenced asset must not be deletable");

    const getResult = await request(`/admin/assets/${thumbAsset.id}`);
    const ref = getResult.body.referencedBy.find((r) => r.type === "PRODUCT_THUMBNAIL");
    assert.ok(ref, "expected a PRODUCT_THUMBNAIL entry in referencedBy");
    assert.equal(ref.id, productId);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, thumbAsset.id] } } });
  }
});

test("asset referenced by a ProductPreset thumbnail cannot be deleted, and shows in referencedBy", async () => {
  const suffix = randomUUID().slice(0, 8);
  const thumbAsset = await createImageAsset(`images/preset-thumb-${suffix}.png`);

  try {
    const preset = await prisma.productPreset.create({
      data: {
        name: `Preset ${suffix}`,
        category: "test",
        config: {},
        thumbnailAssetId: thumbAsset.id,
      },
    });

    const deleteResult = await request(`/admin/assets/${thumbAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "preset-thumbnail-referenced asset must not be deletable");

    const getResult = await request(`/admin/assets/${thumbAsset.id}`);
    const ref = getResult.body.referencedBy.find((r) => r.type === "PRODUCT_PRESET_THUMBNAIL");
    assert.ok(ref, "expected a PRODUCT_PRESET_THUMBNAIL entry in referencedBy");
    assert.equal(ref.id, preset.id);

    await prisma.productPreset.delete({ where: { id: preset.id } });
  } finally {
    await prisma.asset.deleteMany({ where: { id: thumbAsset.id } });
  }
});

test("a truly unreferenced image asset can be deleted", async () => {
  const suffix = randomUUID().slice(0, 8);
  const asset = await createImageAsset(`images/unreferenced-${suffix}.png`);

  const deleteResult = await request(`/admin/assets/${asset.id}`, { method: "DELETE" });
  assert.equal(deleteResult.response.status, 204);

  const remaining = await prisma.asset.findUnique({ where: { id: asset.id } });
  assert.equal(remaining, null);
});
