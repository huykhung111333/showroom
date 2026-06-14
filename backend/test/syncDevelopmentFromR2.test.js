import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverObjects } from "../scripts/syncDevelopmentFromR2.js";

test("development R2 discovery accepts canonical products and HDR environments", () => {
  const result = discoverObjects([
    { key: "public/products/chair/model/original.glb", size: 12 },
    { key: "models/chair.glb", size: 12 },
    { key: "environments/soft-studio.hdr", size: 12 },
    { key: "environments/dusk/hdr/env-1k.hdr", size: 12 },
    { key: "hdr/dusk.hdr", size: 12 },
  ]);

  assert.deepEqual(result.products.map((item) => item.id), ["chair"]);
  assert.deepEqual(
    result.environments.map((item) => item.id),
    ["dusk", "soft-studio"],
  );
  assert.deepEqual(
    result.skipped.map((item) => item.key),
    ["hdr/dusk.hdr", "models/chair.glb"],
  );
});
