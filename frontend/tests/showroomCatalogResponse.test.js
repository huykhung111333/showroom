import assert from "node:assert/strict";
import test from "node:test";
import { validateShowroomCatalogResponse } from "../src/api/responseValidation.js";

const response = {
  data: [{
    id: "showroom-1",
    name: "Gallery",
    slug: "gallery",
    description: "A public gallery",
    spaceType: "BOUNDED_ROOM",
    thumbnailAssetId: "thumbnail-1",
    thumbnailUrl: "https://assets.example/gallery.webp",
    placementCount: 500,
    publishedAt: "2026-07-25T00:00:00.000Z",
  }],
  total: 1,
  limit: 12,
  offset: 0,
};

test("validates the dedicated public showroom card contract", () => {
  assert.deepEqual(validateShowroomCatalogResponse(response), response);
});

test("drops detail fields and rejects malformed card counts", () => {
  const projected = validateShowroomCatalogResponse({
    ...response,
    data: [{ ...response.data[0], placements: [{ id: "detail-only" }] }],
  });
  assert.equal("placements" in projected.data[0], false);
  assert.throws(
    () => validateShowroomCatalogResponse({
      ...response,
      data: [{ ...response.data[0], placementCount: -1 }],
    }),
    /placementCount/,
  );
});
