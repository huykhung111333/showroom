import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizePlacement, hasChanged } from "../src/showroom-v2/editor/placementBaseline.js";

const BASE = {
  instanceLabel: "Chair A",
  position: [1, 0, 2],
  rotation: [0, 0.5, 0],
  scale: [1, 1, 1],
  isInteractive: true,
  overrides: null,
};

describe("normalizePlacement", () => {
  it("extracts comparable fields", () => {
    const result = normalizePlacement(BASE);
    assert.deepEqual(result, {
      instanceLabel: "Chair A",
      position: [1, 0, 2],
      rotation: [0, 0.5, 0],
      scale: [1, 1, 1],
      isInteractive: true,
      overrides: null,
    });
  });

  it("defaults missing fields", () => {
    const result = normalizePlacement({});
    assert.deepEqual(result.position, [0, 0, 0]);
    assert.deepEqual(result.rotation, [0, 0, 0]);
    assert.deepEqual(result.scale, [1, 1, 1]);
    assert.equal(result.isInteractive, true);
    assert.equal(result.overrides, null);
  });

  it("treats isInteractive=false correctly", () => {
    const result = normalizePlacement({ isInteractive: false });
    assert.equal(result.isInteractive, false);
  });

  it("ignores non-comparable fields (id, product, etc.)", () => {
    const result = normalizePlacement({ ...BASE, id: "x", product: { id: "y" }, someOther: 99 });
    assert.equal(Object.prototype.hasOwnProperty.call(result, "id"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(result, "product"), false);
  });
});

describe("hasChanged", () => {
  const baseline = normalizePlacement(BASE);

  it("returns false when nothing changed", () => {
    assert.equal(hasChanged(BASE, baseline), false);
  });

  it("returns false when baseline is null", () => {
    assert.equal(hasChanged(BASE, null), false);
  });

  it("detects instanceLabel change", () => {
    assert.equal(hasChanged({ ...BASE, instanceLabel: "Chair B" }, baseline), true);
  });

  it("detects position change", () => {
    assert.equal(hasChanged({ ...BASE, position: [2, 0, 2] }, baseline), true);
  });

  it("detects rotation change", () => {
    assert.equal(hasChanged({ ...BASE, rotation: [0, 1, 0] }, baseline), true);
  });

  it("detects scale change", () => {
    assert.equal(hasChanged({ ...BASE, scale: [2, 2, 2] }, baseline), true);
  });

  it("detects isInteractive change", () => {
    assert.equal(hasChanged({ ...BASE, isInteractive: false }, baseline), true);
  });

  it("detects overrides change", () => {
    assert.equal(hasChanged({ ...BASE, overrides: { colorId: "c1" } }, baseline), true);
  });

  it("overrides null vs empty object differ", () => {
    const baselineWithOverrides = normalizePlacement({ ...BASE, overrides: {} });
    assert.equal(hasChanged({ ...BASE, overrides: null }, baselineWithOverrides), true);
  });

  it("ignores lock/visibility (not in comparable fields)", () => {
    // Adding extra non-comparable fields should not be detected as changed
    const extraProps = { ...BASE, locked: true, hidden: true };
    assert.equal(hasChanged(extraProps, baseline), false);
  });
});
