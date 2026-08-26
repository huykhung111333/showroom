import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.PUBLIC_STORAGE_BASE_URL ??= "http://cdn.example/storage";

const [
  { default: prisma },
  { shutdownServer, startServer },
  { ASSET_REFERENCE_SHAPES, ASSET_REFERENCE_SHAPE_MATRIX_VERSION, buildExtraAssetReferenceMap },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
  import("../src/lib/assetService.js"),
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

test("reference matrix is versioned and collector output is stable by asset/type/id", async () => {
  assert.equal(ASSET_REFERENCE_SHAPE_MATRIX_VERSION, 4);
  assert.deepEqual(ASSET_REFERENCE_SHAPES, [
    "relational-asset-ids",
    "showroom-snapshot-placements",
    "snapshot-thumbnails",
    "product-snapshot-modelAssetId",
    "gallery-assetId-imageAssetId-key-url-publicUrl-thumbnailUrl",
    "product-preset-thumbnail",
    "product-hotspot-media-key",
    "preview-source-output-jobs",
    "showroom-preview-output-jobs",
    "derivative-source-selected-artifact-jobs",
    "legacy-product-modelUrl",
    "legacy-environment-hdrUrl",
    "showroom-environment-hdr-key-url",
  ]);

  const referenceMap = await buildExtraAssetReferenceMap(prisma);
  const assetIds = [...referenceMap.keys()];
  assert.deepEqual(assetIds, [...assetIds].sort((left, right) => left.localeCompare(right)));
  for (const references of referenceMap.values()) {
    const identities = references.map((ref) => `${ref.type}\0${ref.id}`);
    assert.deepEqual(identities, [...identities].sort((left, right) => left.localeCompare(right)));
  }
});

test("product draft and published snapshots protect their modelAssetId references", async () => {
  const suffix = randomUUID().slice(0, 8);
  const draftProductId = `draft-model-ref-${suffix}`;
  const publishedProductId = `published-model-ref-${suffix}`;
  const relationalModel = await prisma.asset.create({
    data: { key: `models/relational-${suffix}.glb`, kind: "MODEL", status: "READY" },
  });
  const draftModel = await prisma.asset.create({
    data: { key: `models/draft-${suffix}.glb`, kind: "MODEL", status: "READY" },
  });
  const publishedModel = await prisma.asset.create({
    data: { key: `models/published-${suffix}.glb`, kind: "MODEL", status: "READY" },
  });

  try {
    await prisma.product.createMany({ data: [
      { id: draftProductId, name: "Draft model ref", modelUrl: relationalModel.key, modelAssetId: relationalModel.id },
      { id: publishedProductId, name: "Published model ref", modelUrl: relationalModel.key, modelAssetId: relationalModel.id },
    ] });
    await prisma.productDraft.create({
      data: { productId: draftProductId, configSnapshot: { modelAssetId: draftModel.id } },
    });
    await prisma.productPublishedConfig.create({
      data: { productId: publishedProductId, configSnapshot: { modelAssetId: publishedModel.id } },
    });

    const referenceMap = await buildExtraAssetReferenceMap(prisma);
    assert.deepEqual(referenceMap.get(draftModel.id), [
      { type: "PRODUCT_MODEL", id: draftProductId, name: "Draft model ref" },
    ]);
    assert.deepEqual(referenceMap.get(publishedModel.id), [
      { type: "PRODUCT_MODEL", id: publishedProductId, name: "Published model ref" },
    ]);
    assert.equal((await request(`/admin/assets/${draftModel.id}`, { method: "DELETE" })).response.status, 409);
    assert.equal((await request(`/admin/assets/${publishedModel.id}`, { method: "DELETE" })).response.status, 409);
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId: draftProductId } });
    await prisma.productPublishedConfig.deleteMany({ where: { productId: publishedProductId } });
    await prisma.product.deleteMany({ where: { id: { in: [draftProductId, publishedProductId] } } });
    await prisma.asset.deleteMany({ where: { id: { in: [relationalModel.id, draftModel.id, publishedModel.id] } } });
  }
});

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

test("asset referenced only by a showroom draft placement cannot be deleted", async () => {
  const suffix = randomUUID().slice(0, 8);
  const placementAsset = await prisma.asset.create({
    data: { key: `models/showroom-draft-placement-${suffix}.glb`, kind: "MODEL", status: "READY" },
  });
  const showroom = await prisma.showroom.create({ data: { name: `Draft Placement Showroom ${suffix}` } });

  try {
    await prisma.showroomDraft.create({
      data: {
        showroomId: showroom.id,
        configSnapshot: {
          placements: [{ id: `placement-${suffix}`, assetId: placementAsset.id }],
        },
      },
    });

    const deleteResult = await request(`/admin/assets/${placementAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "draft-only placement asset must not be deletable");

    const remaining = await prisma.asset.findUnique({ where: { id: placementAsset.id } });
    assert.ok(remaining, "the referenced asset must remain present");
  } finally {
    await prisma.showroomDraft.deleteMany({ where: { showroomId: showroom.id } });
    await prisma.showroom.deleteMany({ where: { id: showroom.id } });
    await prisma.asset.deleteMany({ where: { id: placementAsset.id } });
  }
});

test("asset used as a pending preview source cannot be deleted", async () => {
  const suffix = randomUUID().slice(0, 8);
  const sourceAsset = await prisma.asset.create({
    data: { key: `models/preview-source-${suffix}.glb`, kind: "MODEL", status: "READY" },
  });

  try {
    await prisma.assetPreviewJob.create({
      data: {
        sourceAssetId: sourceAsset.id,
        sourceKind: "MODEL",
        status: "PENDING",
      },
    });

    const deleteResult = await request(`/admin/assets/${sourceAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "active preview source asset must not be deletable");

    const remaining = await prisma.asset.findUnique({ where: { id: sourceAsset.id } });
    assert.ok(remaining, "the active preview source must remain present");
  } finally {
    await prisma.assetPreviewJob.deleteMany({ where: { sourceAssetId: sourceAsset.id } });
    await prisma.asset.deleteMany({ where: { id: sourceAsset.id } });
  }
});

test("a completed showroom capture output cannot be deleted and is disclosed in referencedBy", async () => {
  const suffix = randomUUID().slice(0, 8);
  const outputAsset = await createImageAsset(`public/previews/showrooms/v1/capture-${suffix}.webp`);
  const showroom = await prisma.showroom.create({
    data: { name: `Capture Output Showroom ${suffix}`, status: "PUBLISHED", publishedAt: new Date() },
  });
  const fingerprint = "c".repeat(64);

  try {
    const job = await prisma.showroomPreviewJob.create({
      data: {
        showroomId: showroom.id,
        sourceFingerprint: fingerprint,
        status: "READY",
        outputImageAssetId: outputAsset.id,
        completedAt: new Date(),
      },
    });

    const detailResult = await request(`/admin/assets/${outputAsset.id}`);
    assert.equal(detailResult.response.status, 200);
    const reference = detailResult.body.referencedBy.find((entry) => entry.type === "SHOWROOM_PREVIEW_OUTPUT");
    assert.ok(reference, "completed showroom capture must be listed as a reference");
    assert.equal(reference.id, job.id);
    assert.equal(reference.name, showroom.id);

    const deleteResult = await request(`/admin/assets/${outputAsset.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409, "completed showroom capture output must not be deletable");
    await assert.rejects(
      prisma.asset.delete({ where: { id: outputAsset.id } }),
      { code: "P2003" },
      "database constraint must protect the output even if the API guard is bypassed",
    );
  } finally {
    await prisma.showroomPreviewJob.deleteMany({ where: { showroomId: showroom.id } });
    await prisma.showroom.deleteMany({ where: { id: showroom.id } });
    await prisma.asset.deleteMany({ where: { id: outputAsset.id } });
  }
});

test("legacy product, environment, and showroom HDR keys remain deletion references", async () => {
  const suffix = randomUUID().slice(0, 8);
  const modelAsset = await prisma.asset.create({
    data: { key: `models/legacy-model-${suffix}.glb`, kind: "MODEL", status: "READY" },
  });
  const environmentAsset = await prisma.asset.create({
    data: { key: `environments/legacy-environment-${suffix}.hdr`, kind: "HDR", status: "READY" },
  });
  const showroomHdrAsset = await prisma.asset.create({
    data: { key: `environments/showroom-environment-${suffix}.hdr`, kind: "HDR", status: "READY" },
  });
  const productId = `legacy-model-ref-${suffix}`;
  const environmentId = `legacy-hdr-ref-${suffix}`;
  const showroom = await prisma.showroom.create({
    data: {
      name: `Legacy HDR Showroom ${suffix}`,
      environmentConfig: { hdrUrl: showroomHdrAsset.key },
    },
  });

  try {
    await prisma.product.create({
      data: { id: productId, name: "Legacy Model Product", modelUrl: modelAsset.key },
    });
    await prisma.environment.create({
      data: { id: environmentId, name: "Legacy HDR Environment", hdrUrl: environmentAsset.key },
    });

    for (const asset of [modelAsset, environmentAsset, showroomHdrAsset]) {
      const deleteResult = await request(`/admin/assets/${asset.id}`, { method: "DELETE" });
      assert.equal(deleteResult.response.status, 409, `${asset.key} must remain protected by its legacy key reference`);
    }
  } finally {
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.environment.deleteMany({ where: { id: environmentId } });
    await prisma.showroom.deleteMany({ where: { id: showroom.id } });
    await prisma.asset.deleteMany({
      where: { id: { in: [modelAsset.id, environmentAsset.id, showroomHdrAsset.id] } },
    });
  }
});

test("gallery imageAssetId, key, publicUrl, and thumbnailUrl aliases remain deletion references", async () => {
  const suffix = randomUUID().slice(0, 8);
  const aliases = ["imageAssetId", "key", "publicUrl", "thumbnailUrl"];
  const assets = await Promise.all(aliases.map((alias) => prisma.asset.create({
    data: { key: `images/gallery-${alias}-${suffix}.png`, kind: "IMAGE", status: "READY" },
  })));
  const productId = `gallery-alias-ref-${suffix}`;

  try {
    await prisma.product.create({
      data: { id: productId, name: "Gallery Alias Product", modelUrl: `models/${productId}.glb` },
    });
    await prisma.productDraft.create({
      data: {
        productId,
        configSnapshot: {
          gallery: assets.map((asset, index) => {
            const alias = aliases[index];
            const value = alias === "imageAssetId"
              ? asset.id
              : alias === "key"
                ? asset.key
                : `${process.env.PUBLIC_STORAGE_BASE_URL}/${asset.key}`;
            return { id: `${alias}-${suffix}`, [alias]: value };
          }),
        },
      },
    });

    for (const asset of assets) {
      const deleteResult = await request(`/admin/assets/${asset.id}`, { method: "DELETE" });
      assert.equal(deleteResult.response.status, 409, `${asset.key} must remain protected by its gallery alias`);
    }
  } finally {
    await prisma.productDraft.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({ where: { id: { in: assets.map((asset) => asset.id) } } });
  }
});

test("an unknown or malformed snapshot shape fails the deletion scan closed", async () => {
  const suffix = randomUUID().slice(0, 8);
  const candidate = await createImageAsset(`images/fail-closed-${suffix}.png`);
  const futureShowroom = await prisma.showroom.create({ data: { name: `Future Snapshot ${suffix}` } });
  const malformedProductId = `malformed-snapshot-${suffix}`;

  try {
    await prisma.showroomDraft.create({
      data: {
        showroomId: futureShowroom.id,
        configSnapshot: { schemaVersion: 999, placements: [] },
      },
    });

    let deleteResult = await request(`/admin/assets/${candidate.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409);
    assert.equal(deleteResult.body.details?.code, "ASSET_REFERENCE_SCAN_INCOMPLETE");

    await prisma.showroomDraft.deleteMany({ where: { showroomId: futureShowroom.id } });
    await prisma.product.create({
      data: { id: malformedProductId, name: "Malformed Snapshot", modelUrl: `models/${malformedProductId}.glb` },
    });
    await prisma.productDraft.create({
      data: { productId: malformedProductId, configSnapshot: { schemaVersion: 1, gallery: "not-an-array" } },
    });

    deleteResult = await request(`/admin/assets/${candidate.id}`, { method: "DELETE" });
    assert.equal(deleteResult.response.status, 409);
    assert.equal(deleteResult.body.details?.code, "ASSET_REFERENCE_SCAN_INCOMPLETE");

    const remaining = await prisma.asset.findUnique({ where: { id: candidate.id } });
    assert.ok(remaining, "an incomplete scan must never delete a candidate");
  } finally {
    await prisma.showroomDraft.deleteMany({ where: { showroomId: futureShowroom.id } });
    await prisma.productDraft.deleteMany({ where: { productId: malformedProductId } });
    await prisma.product.deleteMany({ where: { id: malformedProductId } });
    await prisma.showroom.deleteMany({ where: { id: futureShowroom.id } });
    await prisma.asset.deleteMany({ where: { id: candidate.id } });
  }
});

test("a truly unreferenced image asset remains protected until approved cleanup is available", async () => {
  const suffix = randomUUID().slice(0, 8);
  const asset = await createImageAsset(`images/unreferenced-${suffix}.png`);

  const deleteResult = await request(`/admin/assets/${asset.id}`, { method: "DELETE" });
  assert.equal(deleteResult.response.status, 503);
  assert.equal(deleteResult.body.details?.code, "ASSET_DELETION_REQUIRES_APPROVED_CLEANUP");

  const remaining = await prisma.asset.findUnique({ where: { id: asset.id } });
  assert.ok(remaining);
  await prisma.asset.delete({ where: { id: asset.id } });
});

test("derivative source, selected output, and attempt artifact are deletion references", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const fingerprint = "a".repeat(64);
  const source = await prisma.asset.create({ data: {
    key: `models/derivative-source-${suffix}.glb`, kind: "MODEL", status: "READY", contentSha256: fingerprint,
  } });
  const job = await prisma.assetDerivativeJob.create({ data: {
    sourceAssetId: source.id, tier: "BALANCED", recipeVersion: 1, sourceFingerprint: fingerprint,
  } });
  const artifact = await prisma.asset.create({ data: {
    key: `models/derived/${source.id}/balanced-r1-test-${suffix}.glb`, kind: "MODEL", status: "READY",
    contentSha256: "b".repeat(64), derivativeJobId: job.id,
  } });
  await prisma.assetDerivativeJob.update({
    where: { id: job.id },
    data: { status: "READY", selectedOutputModelAssetId: artifact.id, completedAt: new Date() },
  });

  try {
    const picker = await request(`/admin/assets?search=${suffix}`);
    assert.equal(picker.response.status, 200);
    assert.equal(picker.body.data.some((entry) => entry.id === artifact.id), false);
    const sourceGet = await request(`/admin/assets/${source.id}`);
    assert.ok(sourceGet.body.referencedBy.some((entry) => entry.type === "DERIVATIVE_SOURCE"));
    const sourceDelete = await request(`/admin/assets/${source.id}`, { method: "DELETE" });
    assert.equal(sourceDelete.response.status, 409);
    const artifactGet = await request(`/admin/assets/${artifact.id}`);
    assert.ok(artifactGet.body.referencedBy.some((entry) => entry.type === "DERIVATIVE_SELECTED_OUTPUT"));
    assert.ok(artifactGet.body.referencedBy.some((entry) => entry.type === "DERIVATIVE_ARTIFACT"));
    const artifactDelete = await request(`/admin/assets/${artifact.id}`, { method: "DELETE" });
    assert.equal(artifactDelete.response.status, 409);
  } finally {
    await prisma.assetDerivativeJob.update({ where: { id: job.id }, data: { selectedOutputModelAssetId: null } });
    await prisma.asset.delete({ where: { id: artifact.id } });
    await prisma.assetDerivativeJob.delete({ where: { id: job.id } });
    await prisma.asset.delete({ where: { id: source.id } });
  }
});
