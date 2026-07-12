import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { findPendingLocalCaptureIds, hasPendingLocalCaptures } from "../src/stores/mediaGallery.js";

describe("findPendingLocalCaptureIds", () => {
  it("returns an empty set when nothing is pending", () => {
    const ids = findPendingLocalCaptureIds({ thumbnailAssetId: "asset-1", gallery: [{ assetId: "asset-2" }] });
    assert.equal(ids.size, 0);
  });

  it("finds a pending thumbnail", () => {
    const ids = findPendingLocalCaptureIds({ thumbnailAssetId: "local-capture-abc", gallery: [] });
    assert.deepEqual([...ids], ["local-capture-abc"]);
  });

  it("finds a pending gallery item", () => {
    const ids = findPendingLocalCaptureIds({
      thumbnailAssetId: "asset-1",
      gallery: [{ assetId: "asset-2" }, { assetId: "local-capture-xyz" }],
    });
    assert.deepEqual([...ids], ["local-capture-xyz"]);
  });

  it("dedupes when the same local capture is both the thumbnail and a gallery item", () => {
    const ids = findPendingLocalCaptureIds({
      thumbnailAssetId: "local-capture-abc",
      gallery: [{ assetId: "local-capture-abc" }],
    });
    assert.equal(ids.size, 1);
    assert.deepEqual([...ids], ["local-capture-abc"]);
  });

  it("handles a missing/empty config without throwing", () => {
    assert.equal(findPendingLocalCaptureIds({}).size, 0);
    assert.equal(findPendingLocalCaptureIds({ gallery: null }).size, 0);
  });
});

describe("hasPendingLocalCaptures", () => {
  it("is false when nothing is pending", () => {
    assert.equal(hasPendingLocalCaptures({ thumbnailAssetId: "asset-1", gallery: [] }), false);
  });

  it("is true when a capture is pending anywhere", () => {
    assert.equal(hasPendingLocalCaptures({ thumbnailAssetId: "local-capture-1", gallery: [] }), true);
    assert.equal(hasPendingLocalCaptures({ gallery: [{ assetId: "local-capture-2" }] }), true);
  });
});
