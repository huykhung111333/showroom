import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const { computeHotspotFadeOpacity } = await import("../src/canvas/hotspotDistanceFade.js");

describe("computeHotspotFadeOpacity", () => {
  it("is fully opaque when maxDistance is 0 (unlimited), regardless of distance", () => {
    assert.equal(computeHotspotFadeOpacity(0, 0), 1);
    assert.equal(computeHotspotFadeOpacity(1000, 0), 1);
  });

  it("is fully opaque within the inner 70% band of maxDistance", () => {
    assert.equal(computeHotspotFadeOpacity(0, 10), 1);
    assert.equal(computeHotspotFadeOpacity(6.9, 10), 1);
    assert.equal(computeHotspotFadeOpacity(7, 10), 1);
  });

  it("reaches exactly 0 at and beyond maxDistance", () => {
    assert.equal(computeHotspotFadeOpacity(10, 10), 0);
    assert.equal(computeHotspotFadeOpacity(15, 10), 0);
  });

  it("fades linearly between the inner band and maxDistance", () => {
    // band = [7, 10]; midpoint 8.5 -> 0.5
    assert.equal(computeHotspotFadeOpacity(8.5, 10), 0.5);
  });

  it("treats a negative maxDistance the same as 0 (unlimited)", () => {
    assert.equal(computeHotspotFadeOpacity(5, -3), 1);
  });

  it("treats negative distance as 0", () => {
    assert.equal(computeHotspotFadeOpacity(-5, 10), 1);
  });
});
