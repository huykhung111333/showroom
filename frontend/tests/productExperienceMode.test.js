import assert from "node:assert/strict";
import test from "node:test";
import {
  PRODUCT_VIEW_MODE_IDS,
  isProductViewMode,
  normalizeProductViewMode,
} from "../../shared/productViewModes.js";

test("Product Experience is a first-class third view mode", () => {
  assert.deepEqual(PRODUCT_VIEW_MODE_IDS, ["orbit", "showcase", "experience"]);
  assert.equal(isProductViewMode("experience"), true);
  assert.equal(normalizeProductViewMode("experience"), "experience");
});
