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
    thumbnailAsset: { select: { key: true } },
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
      thumbnailAsset: { key: "images/gallery.webp" },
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
    "placementCount",
    "publishedAt",
  ]);
  assert.equal(card.thumbnailUrl, "http://cdn.example/storage/images/gallery.webp");
  assert.equal(card.placementCount, 500);
});

test("public showroom card list performs one bounded query plus one count", async () => {
  const calls = [];
  const client = {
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
  assert.deepEqual(calls[0].args.select, publicShowroomCardSelect);
});
