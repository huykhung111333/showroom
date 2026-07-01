import assert from "node:assert/strict";
import { test } from "node:test";
import { environmentIdForKey } from "../src/lib/environmentCatalog.js";
import { discoverObjects } from "../scripts/syncDevelopmentFromR2.js";

test("development R2 discovery accepts canonical products and HDR environments", () => {
  const result = discoverObjects([
    { key: "public/products/chair/model/original.glb", size: 12 },
    { key: "models/sofa.glb", size: 12 },
    { key: "environments/soft-studio.hdr", size: 12 },
    { key: "environments/studio_small_09_2k.hdr", size: 12 },
    { key: "environments/dusk/hdr/env-1k.hdr", size: 12 },
    { key: "environments/env-garbage.happlication/octet-stream", size: 12 },
    { key: "hdr/dusk.hdr", size: 12 },
  ]);

  assert.deepEqual(
    result.products.map((item) => item.id).sort(),
    ["chair", "sofa"],
  );
  assert.deepEqual(
    result.environments.map((item) => item.id),
    ["dusk", "soft-studio", "studio-small-09-2k"],
  );
  assert.deepEqual(
    result.skipped.map((item) => item.key),
    ["hdr/dusk.hdr"],
  );
});

test("development R2 discovery skips models/ files with invalid id format", () => {
  const result = discoverObjects([
    { key: "models/My Product.glb", size: 12 },
    { key: "models/UPPERCASE.glb", size: 12 },
    { key: "models/valid-id.glb", size: 12 },
  ]);

  assert.deepEqual(result.products.map((item) => item.id), ["valid-id"]);
  assert.equal(result.skipped.length, 2);
});

test("HDR sync derives environment ids from flat and nested R2 keys", () => {
  assert.equal(environmentIdForKey("environments/studio_small_09_2k.hdr"), "studio-small-09-2k");
  assert.equal(environmentIdForKey("environments/pt/sunset_2k.hdr"), "pt");
  assert.equal(environmentIdForKey("environments/not-hdr.txt"), null);
});
