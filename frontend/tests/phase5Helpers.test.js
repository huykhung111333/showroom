import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildRuntimeOverrideState } from "../src/showroom-v2/runtimeOverrides.js";
import { applySpawnCameraPose } from "../src/showroom-v2/editor/thumbnailCapture.js";

describe("Phase 5 runtime overrides", () => {
  const config = {
    defaultColorId: "default-color",
    defaultMaterialId: "default-material",
    colors: [{ id: "default-color" }, { id: "blue" }],
    materials: [{ id: "default-material" }, { id: "metal" }],
  };

  test("applies valid overrides including tourAvailable=false", () => {
    const state = buildRuntimeOverrideState(
      { colorId: "blue", materialId: "metal", environmentId: "dusk", hotspotsVisible: false, tourAvailable: false, introAnimation: false },
      config,
      "dawn",
      (id) => ["dawn", "dusk"].includes(id),
    );
    assert.equal(state.selectedColorId, "blue");
    assert.equal(state.selectedMaterialId, "metal");
    assert.equal(state.selectedEnvironmentId, "dusk");
    assert.equal(state.hotspotsVisible, false);
    assert.equal(state.tourAvailable, false);
    assert.equal(state.isIntroActive, false);
  });

  test("stale references safely inherit defaults", () => {
    const state = buildRuntimeOverrideState(
      { colorId: "missing", materialId: "missing", environmentId: "missing" },
      config,
      "dawn",
      () => false,
    );
    assert.equal(state.selectedColorId, "default-color");
    assert.equal(state.selectedMaterialId, "default-material");
    assert.equal(state.selectedEnvironmentId, "dawn");
    assert.equal(state.tourAvailable, true);
  });
});

test("spawn thumbnail pose preserves exact position including Y and direction", () => {
  const calls = [];
  const camera = {
    position: { set: (...values) => calls.push(["position", values]) },
    lookAt: (...values) => calls.push(["lookAt", values]),
    updateMatrixWorld: (force) => calls.push(["update", force]),
  };
  applySpawnCameraPose(camera, { position: [4, 2.75, -3], direction: [-1, 0.5, 2] });
  assert.deepEqual(calls, [
    ["position", [4, 2.75, -3]],
    ["lookAt", [3, 3.25, -1]],
    ["update", true],
  ]);
});
