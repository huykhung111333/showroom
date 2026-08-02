import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createLocalLight,
  duplicateLocalLight,
  LOCAL_LIGHT_TYPES,
  MAX_LOCAL_LIGHTS,
  normalizeLocalLights,
  removeLocalLight,
  selectRenderableLocalLights,
  updateLocalLight,
} from "../src/showroom-v2/localLights.js";

describe("local light helpers", () => {
  it("creates a bounded non-shadowing point light", () => {
    const light = createLocalLight(LOCAL_LIGHT_TYPES.POINT, {
      id: "lamp-1",
      position: [1, 1.4, -2],
    });

    assert.equal(light.id, "lamp-1");
    assert.equal(light.type, "point");
    assert.deepEqual(light.position, [1, 1.4, -2]);
    assert.equal(light.decay, 2);
    assert.equal(light.castShadow, false);
  });

  it("normalizes invalid values without truncating repairable draft data", () => {
    const lights = Array.from({ length: MAX_LOCAL_LIGHTS + 2 }, (_, index) => ({
      id: `lamp-${index}`,
      type: index === 0 ? "unknown" : "point",
      color: index === 0 ? "bad" : "#ffd7a3",
      intensity: index === 0 ? 999 : 8,
      distance: index === 0 ? -2 : 6,
      decay: 99,
    }));
    const normalized = normalizeLocalLights(lights);

    assert.equal(normalized.length, MAX_LOCAL_LIGHTS + 2);
    assert.equal(normalized[0].type, "point");
    assert.equal(normalized[0].color, "#ffd7a3");
    assert.equal(normalized[0].intensity, 50);
    assert.equal(normalized[0].distance, 0);
    assert.equal(normalized[0].decay, 2);
    assert.equal(normalized[0].castShadow, false);
  });

  it("limits public rendering without mutating the draft", () => {
    const source = Array.from({ length: MAX_LOCAL_LIGHTS + 3 }, (_, index) => ({
      id: `lamp-${index}`,
      type: "point",
    }));
    const renderable = selectRenderableLocalLights(source);

    assert.equal(renderable.length, MAX_LOCAL_LIGHTS);
    assert.equal(source.length, MAX_LOCAL_LIGHTS + 3);
  });

  it("updates, duplicates and removes point lights immutably", () => {
    const source = [createLocalLight("point", { id: "lamp-1" })];
    const updated = updateLocalLight(source, "lamp-1", { intensity: 12 });
    const duplicated = duplicateLocalLight(source, "lamp-1", { id: "lamp-2" });
    const removed = removeLocalLight(duplicated, "lamp-1");

    assert.equal(source[0].intensity, 8);
    assert.equal(updated[0].intensity, 12);
    assert.deepEqual(duplicated.map((light) => light.id), ["lamp-1", "lamp-2"]);
    assert.deepEqual(duplicated[1].position, [0.4, 1.4, 0.4]);
    assert.deepEqual(removed.map((light) => light.id), ["lamp-2"]);
  });
});
