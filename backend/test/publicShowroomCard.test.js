import assert from "node:assert/strict";
import test from "node:test";
import {
  listPublicShowroomCards,
  publicShowroomCardSelect,
  serializePublicShowroomCard,
} from "../src/lib/publicShowroomCard.js";

test("public showroom card query selects only card fields and aggregate count", () => {
  assert.deepEqual(publicShowroomCardSelect, {
    id: true,
    name: true,
    slug: true,
    description: true,
    spaceType: true,
    thumbnailAssetId: true,
    thumbnailAsset: { select: { key: true, kind: true, status: true } },
    previewJobs: {
      where: { purpose: "CARD" },
      take: 1,
      orderBy: { updatedAt: "desc" },
      select: {
        status: true,
        completedAt: true,
        outputImageAsset: { select: { key: true, kind: true, status: true } },
      },
    },
    publishedAt: true,
    _count: { select: { placements: true } },
  });
  assert.equal("placements" in publicShowroomCardSelect, false);
  assert.equal("draft" in publicShowroomCardSelect, false);
  assert.equal("publishedConfig" in publicShowroomCardSelect, false);
});

test("public showroom card serializer exposes the locked lightweight contract", () => {
  const card = serializePublicShowroomCard(
    { protocol: "https", get: () => "showroom.example" },
    {
      id: "showroom-1",
      name: "Gallery",
      slug: "gallery",
      description: "A public gallery",
      spaceType: "BOUNDED_ROOM",
      thumbnailAssetId: "thumbnail-1",
    thumbnailAsset: { key: "images/gallery.webp", kind: "IMAGE", status: "READY" },
    publishedGallery: [
      { id: "gallery-1", assetId: "detail-1", altText: "A hand-finished ceramic object" },
      { id: "gallery-2", assetId: "detail-2", altText: "A material detail" },
      { id: "gallery-3", assetId: "detail-3", altText: "Not returned because the card is bounded" },
    ],
    galleryAssets: [
      { id: "detail-1", key: "images/detail-1.webp", kind: "IMAGE", status: "READY" },
      { id: "detail-2", key: "images/detail-2.webp", kind: "IMAGE", status: "READY" },
      { id: "detail-3", key: "images/detail-3.webp", kind: "IMAGE", status: "READY" },
    ],
      publishedAt: new Date("2026-07-25T00:00:00.000Z"),
      _count: { placements: 500 },
    },
  );

  assert.deepEqual(Object.keys(card), [
    "id",
    "name",
    "slug",
    "description",
    "spaceType",
    "thumbnailAssetId",
    "thumbnailUrl",
    "visual",
    "gallery",
    "placementCount",
    "publishedAt",
  ]);
  assert.equal(card.thumbnailUrl, "http://cdn.example/storage/images/gallery.webp");
  assert.equal(card.visual.origin, "MANUAL");
  assert.deepEqual(card.gallery, [
    { id: "gallery-1", url: "http://cdn.example/storage/images/detail-1.webp", altText: "A hand-finished ceramic object" },
    { id: "gallery-2", url: "http://cdn.example/storage/images/detail-2.webp", altText: "A material detail" },
  ]);
  assert.equal(card.placementCount, 500);
});

test("public showroom card excludes unpublished, non-image and unavailable gallery assets", () => {
  const card = serializePublicShowroomCard({}, {
    id: "showroom-gallery-filter",
    name: "Gallery filter",
    slug: "gallery-filter",
    description: null,
    spaceType: "INFINITE_STUDIO",
    thumbnailAssetId: null,
    thumbnailAsset: null,
    publishedGallery: [
      { id: "ready", assetId: "ready-image", altText: "Ready image" },
      { id: "model", assetId: "model-asset", altText: "Model must not leak" },
      { id: "pending", assetId: "pending-image", altText: "Pending image must not leak" },
      { id: "missing", assetId: "missing-image", altText: "Missing image must not leak" },
    ],
    galleryAssets: [
      { id: "ready-image", key: "images/ready.webp", kind: "IMAGE", status: "READY" },
      { id: "model-asset", key: "models/private.glb", kind: "MODEL", status: "READY" },
      { id: "pending-image", key: "images/pending.webp", kind: "IMAGE", status: "PENDING" },
    ],
    previewJobs: [],
    publishedAt: new Date(),
    _count: { placements: 0 },
  });

  assert.deepEqual(card.gallery, [
    { id: "ready", url: "http://cdn.example/storage/images/ready.webp", altText: "Ready image" },
  ]);
});

test("public showroom card skips gallery items without their own public identity", () => {
  const card = serializePublicShowroomCard({}, {
    id: "showroom-gallery-public-id",
    name: "Gallery identity",
    slug: "gallery-identity",
    description: null,
    spaceType: "INFINITE_STUDIO",
    thumbnailAssetId: null,
    thumbnailAsset: null,
    publishedGallery: [{ assetId: "detail-1", altText: "Must stay private" }],
    galleryAssets: [{ id: "detail-1", key: "images/detail-1.webp", kind: "IMAGE", status: "READY" }],
    previewJobs: [],
    publishedAt: new Date(),
    _count: { placements: 0 },
  });

  assert.deepEqual(card.gallery, []);
});

test("public showroom card uses a completed generated capture when no manual image exists", () => {
  const card = serializePublicShowroomCard({}, {
    id: "showroom-auto",
    name: "Automatic Gallery",
    slug: "automatic-gallery",
    description: null,
    spaceType: "INFINITE_STUDIO",
    thumbnailAssetId: null,
    thumbnailAsset: null,
    previewJobs: [{
      status: "READY",
      completedAt: new Date("2026-08-24T00:00:00.000Z"),
      outputImageAsset: { key: "public/previews/showrooms/v1/auto.webp", kind: "IMAGE", status: "READY" },
    }],
    publishedAt: new Date("2026-08-24T00:00:00.000Z"),
    _count: { placements: 3 },
  });

  assert.equal(card.thumbnailUrl, "http://cdn.example/storage/public/previews/showrooms/v1/auto.webp");
  assert.equal(card.visual.origin, "SHOWROOM_CAPTURE");
  assert.equal(card.visual.isAutoGenerated, true);
});

test("public showroom card list performs bounded card, gallery-asset and count queries", async () => {
  const calls = [];
  const client = {
    asset: {
      findMany: async (args) => {
        calls.push({ operation: "asset.findMany", args });
        return [];
      },
    },
    showroom: {
      findMany: async (args) => {
        calls.push({ operation: "findMany", args });
        return [];
      },
      count: async (args) => {
        calls.push({ operation: "count", args });
        return 0;
      },
    },
  };
  const query = {
    where: { status: "PUBLISHED" },
    orderBy: [{ publishedAt: "desc" }],
    limit: 12,
    offset: 0,
  };

  const result = await listPublicShowroomCards({}, query, client);
  assert.deepEqual(result, { data: [], total: 0, limit: 12, offset: 0 });
  assert.equal(calls.filter((call) => call.operation === "findMany").length, 1);
  assert.equal(calls.filter((call) => call.operation === "count").length, 1);
  assert.equal(calls.filter((call) => call.operation === "asset.findMany").length, 0);
  assert.deepEqual(calls[0].args.select, publicShowroomCardSelect);
});

test("public showroom card list fetches gallery assets only for the first two published items", async () => {
  const calls = [];
  const client = {
    $queryRaw: async (query) => {
      calls.push({ operation: "gallery.query", query });
      return [{
        showroomId: "showroom-1",
        gallery: [
          { id: "first", assetId: "asset-1" },
          { id: "second", assetId: "asset-2" },
        ],
      }];
    },
    asset: {
      findMany: async (args) => {
        calls.push({ operation: "asset.findMany", args });
        return [];
      },
    },
    showroom: {
      findMany: async () => [{
        id: "showroom-1", name: "Bounded gallery", slug: "bounded-gallery", description: null,
        spaceType: "INFINITE_STUDIO", thumbnailAssetId: null, thumbnailAsset: null, previewJobs: [],
        publishedAt: new Date(), _count: { placements: 0 },
      }],
      count: async () => 1,
    },
  };

  await listPublicShowroomCards({}, { where: {}, countWhere: {}, orderBy: [], limit: 12, offset: 0 }, client);
  assert.deepEqual(calls.find((call) => call.operation === "asset.findMany").args.where.id.in, ["asset-1", "asset-2"]);
  assert.equal(calls.filter((call) => call.operation === "gallery.query").length, 1);
});
