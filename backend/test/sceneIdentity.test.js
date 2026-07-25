import assert from "node:assert/strict";
import test from "node:test";

import {
  getStableSceneId,
  validateSceneCollectionIds,
} from "../src/lib/sceneIdentity.js";

process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/showroom_test";
const { normalizePlacements } = await import("../src/lib/showroomService.js");

test("scene identity validation requires IDs and reports duplicates without echoing them", () => {
  const unsafeDuplicateId = "duplicate\nprivate";
  const issues = validateSceneCollectionIds(
    [{ id: unsafeDuplicateId }, { id: unsafeDuplicateId }, {}],
    { path: "lights", label: "Light", codePrefix: "LIGHT" },
  );

  assert.deepEqual(issues.map(({ code, field }) => ({ code, field })), [
    { code: "LIGHT_DUPLICATE_ID", field: "lights[1].id" },
    { code: "LIGHT_MISSING_ID", field: "lights[2].id" },
  ]);
  assert.ok(issues.every((entry) => !entry.message.includes(unsafeDuplicateId)));
});

test("scene identity supports legacy localId without weakening uniqueness", () => {
  assert.deepEqual(getStableSceneId({ localId: "legacy-1" }, ["id", "localId"]), {
    id: "legacy-1",
    key: "localId",
  });
  const issues = validateSceneCollectionIds(
    [{ id: "same" }, { localId: "same" }],
    {
      path: "placements",
      label: "Placement",
      codePrefix: "PLACEMENT",
      idKeys: ["id", "localId"],
    },
  );
  assert.equal(issues[0].code, "PLACEMENT_DUPLICATE_ID");
});

test("placement normalization preserves canonical and legacy stable IDs", () => {
  const placements = normalizePlacements([
    { id: "placement-canonical", assetId: "asset-1" },
    { localId: "placement-legacy", assetId: "asset-2" },
  ]);
  assert.equal(placements[0].id, "placement-canonical");
  assert.equal(placements[1].id, "placement-legacy");
});

test("published placement IDs are deterministic per showroom and globally namespaced", () => {
  const source = [{ localId: "placement-1", assetId: "asset-1" }];
  const first = normalizePlacements(source, "showroom-a")[0].id;
  assert.equal(normalizePlacements(source, "showroom-a")[0].id, first);
  assert.notEqual(normalizePlacements(source, "showroom-b")[0].id, first);
  assert.match(first, /^c[0-9a-f]{31}$/);
});
