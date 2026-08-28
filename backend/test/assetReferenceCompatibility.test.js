import assert from "node:assert/strict";
import { test } from "node:test";
import { buildExtraAssetReferenceMap } from "../src/lib/assetService.js";

test("reference scan accepts an empty optional gallery locator when assetId is present", async () => {
  const client = referenceClient({
    productPublished: [{
      product: { id: "product-1", name: "Legacy product" },
      configSnapshot: { gallery: [{ assetId: "image-1", key: "" }] },
    }],
    assets: [{ id: "image-1", key: "images/catalog/legacy.webp" }],
  });

  const references = await buildExtraAssetReferenceMap(client);

  assert.deepEqual(references.get("image-1"), [
    { type: "PRODUCT_GALLERY", id: "product-1", name: "Legacy product" },
  ]);
});

function referenceClient({ productPublished = [], assets = [] } = {}) {
  const collection = (rows) => ({ findMany: async () => rows });
  return {
    showroomDraft: collection([]),
    showroomPublishedConfig: collection([]),
    productDraft: collection([]),
    productPublishedConfig: collection(productPublished),
    productPreset: collection([]),
    product: collection([]),
    environment: collection([]),
    showroom: collection([]),
    asset: collection(assets),
  };
}
