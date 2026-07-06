import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildRuntimeOverrideState } from "../src/showroom-v2/runtimeOverrides.js";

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
