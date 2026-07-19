import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  roundTransform,
  directionToYaw,
  placementModelKey,
  formatVectorSummary,
  vec3OrDefault,
  upsertAsset,
  recoveryKey,
  MIN_PLACEMENT_SCALE,
  isValidPlacementScale,
  publishActionLabelKey,
} from "../src/admin/showroomEditorHelpers.js";

describe("showroomEditorHelpers (T21 extraction)", () => {
  it("roundTransform trims float noise to 4 decimals", () => {
    assert.equal(roundTransform(1.234567), 1.2346);
    assert.equal(roundTransform(2), 2);
  });

  it("directionToYaw returns 0 for forward (-z) and ±pi/2 for sideways", () => {
    assert.equal(Math.abs(directionToYaw([0, 0, -1])) < 1e-9, true);
    assert.ok(Math.abs(directionToYaw([1, 0, 0]) - Math.PI / 2) < 1e-9);
  });

  it("placementModelKey prefers modelUrl, then asset.publicUrl, then assetId", () => {
    assert.equal(placementModelKey({ modelUrl: "a", assetId: "b" }), "a");
    assert.equal(placementModelKey({ asset: { publicUrl: "u" }, assetId: "b" }), "u");
    assert.equal(placementModelKey({ assetId: "b" }), "b");
    assert.equal(placementModelKey(null), "");
  });

  it("formatVectorSummary formats to 2 decimals and tolerates junk", () => {
    assert.equal(formatVectorSummary([1, 2, 3]), "1.00, 2.00, 3.00");
    assert.equal(formatVectorSummary(null), "0.00, 0.00, 0.00");
  });

  it("vec3OrDefault returns a 3-tuple or the fallback", () => {
    const fallback = [9, 9, 9];
    assert.deepEqual(vec3OrDefault([1, 2, 3], fallback), [1, 2, 3]);
    assert.equal(vec3OrDefault([1, 2], fallback), fallback);
    assert.equal(vec3OrDefault("nope", fallback), fallback);
  });

  it("upsertAsset replaces by id immutably (no duplicates)", () => {
    const assets = [{ id: "a", v: 1 }, { id: "b", v: 1 }];
    const next = upsertAsset(assets, { id: "a", v: 2 });
    assert.equal(next.length, 2);
    assert.equal(next.find((x) => x.id === "a").v, 2);
    assert.notEqual(next, assets, "returns a new array");
    // Appends when the id is new.
    assert.equal(upsertAsset(assets, { id: "c", v: 1 }).length, 3);
  });

  it("recoveryKey namespaces by showroom id", () => {
    assert.equal(recoveryKey("s1"), "showroom-editor-recovery:s1");
  });

  it("accepts only finite placement scales at or above the minimum", () => {
    assert.equal(MIN_PLACEMENT_SCALE, 0.01);
    assert.equal(isValidPlacementScale([0.01, 1, 2]), true);
    assert.equal(isValidPlacementScale([0, 1, 1]), false);
    assert.equal(isValidPlacementScale([-1, 1, 1]), false);
    assert.equal(isValidPlacementScale([Number.NaN, 1, 1]), false);
    assert.equal(isValidPlacementScale([Number.POSITIVE_INFINITY, 1, 1]), false);
  });

  it("uses update copy when publishing an existing public version", () => {
    assert.equal(publishActionLabelKey("DRAFT"), "shell.publish");
    assert.equal(publishActionLabelKey("PUBLISHED"), "shell.updatePublished");
    assert.equal(publishActionLabelKey("UNLISTED"), "shell.updatePublished");
  });
});
