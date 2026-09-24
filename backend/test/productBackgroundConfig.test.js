import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeProductBackgroundConfig,
  validateProductBackgroundConfig,
} from "../../shared/productBackgroundConfig.js";

test("solid product backgrounds accept a hex color without persisting floor settings", () => {
  assert.deepEqual(
    normalizeProductBackgroundConfig({ mode: "solid", color: "#D9E2EC", syncFloor: true }),
    { mode: "solid", color: "#d9e2ec" },
  );
  assert.deepEqual(validateProductBackgroundConfig({ mode: "solid", color: "#D9E2EC", syncFloor: true }), []);
});

test("product backgrounds reject invalid modes and colors", () => {
  for (const value of [
    { mode: "gradient" },
    { mode: "solid", color: "blue" },
  ]) {
    assert.equal(validateProductBackgroundConfig(value)[0].code, "INVALID_PRODUCT_BACKGROUND");
  }
});
