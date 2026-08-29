import assert from "node:assert/strict";
import test from "node:test";
import { validateProductExperienceConfig } from "../src/lib/productExperienceConfig.js";

test("Product Experience supersedes retired room-skin validation", () => {
  assert.deepEqual(validateProductExperienceConfig({ roomAssetId: "room-1" }, { viewMode: "experience" }), []);
  assert.equal(validateProductExperienceConfig({ roomAssetId: "room-1" }, { viewMode: "orbit" })[0].code, "PRODUCT_EXPERIENCE_UNAVAILABLE");
});
