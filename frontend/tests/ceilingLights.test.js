import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const {
  CEILING_LIGHT_TYPES,
  MAX_CEILING_LIGHTS,
  attachCeilingLightToCeiling,
  autoDistributeCeilingLights,
  ceilingHeightFromRoom,
  createCeilingLight,
  duplicateCeilingLight,
  kelvinToHex,
  normalizeCeilingLights,
  removeCeilingLight,
  targetFromBounds,
  updateCeilingLight,
} = await import("../src/showroom-v2/ceilingLights.js");

describe("ceiling light helpers", () => {
  it("normalizes missing ceiling lights to an empty list", () => {
    assert.deepEqual(normalizeCeilingLights(null), []);
    assert.deepEqual(normalizeCeilingLights({}), []);
  });

  it("creates panel and spot defaults", () => {
    const panel = createCeilingLight(CEILING_LIGHT_TYPES.PANEL, { id: "panel-1", roomConfig: { height: 4 } });
    assert.equal(panel.id, "panel-1");
    assert.equal(panel.type, "panel");
    assert.equal(panel.position[1], 3.95);
    assert.equal(panel.width, 2);
    assert.equal(panel.visibleInViewer, false);

    const spot = createCeilingLight(CEILING_LIGHT_TYPES.SPOT, { id: "spot-1" });
    assert.equal(spot.type, "spot");
    assert.equal(spot.castShadow, false);
    assert.deepEqual(spot.target, [0, 0, 0]);
  });

  it("clamps invalid numeric values", () => {
    const [panel, spot] = normalizeCeilingLights([
      { id: "panel", type: "panel", intensity: 99, width: -1, height: 20, color: "bad" },
      { id: "spot", type: "spot", angle: 99, penumbra: -2, distance: 100, intensity: -5 },
    ]);

    assert.equal(panel.intensity, 20);
    assert.equal(panel.width, 0.1);
    assert.equal(panel.height, 8);
    assert.equal(panel.color, "#ffffff");
    assert.equal(spot.intensity, 0);
    assert.equal(spot.angle, 1.2);
    assert.equal(spot.penumbra, 0);
    assert.equal(spot.distance, 50);
  });

  it("updates and removes lights without mutating the source list", () => {
    const source = [createCeilingLight("panel", { id: "a" }), createCeilingLight("spot", { id: "b" })];
    const updated = updateCeilingLight(source, "a", { label: "Main panel", intensity: 5 });
    const removed = removeCeilingLight(source, "b");

    assert.equal(source[0].label, "Ceiling panel");
    assert.equal(updated[0].label, "Main panel");
    assert.equal(updated[0].intensity, 5);
    assert.deepEqual(removed.map((light) => light.id), ["a"]);
  });

  it("attaches a light to the configured ceiling height", () => {
    const light = createCeilingLight("panel", { id: "a", patch: { position: [1, 1, 2] } });
    assert.deepEqual(attachCeilingLightToCeiling(light, { height: 5 }).position, [1, 4.95, 2]);
    assert.equal(attachCeilingLightToCeiling(light, {}).position[1], 3.85);
  });

  it("uses bounds center as an aim target", () => {
    assert.deepEqual(targetFromBounds({ center: [1, 2, 3] }), [1, 2, 3]);
    assert.deepEqual(targetFromBounds(null, [4, 5, 6]), [4, 5, 6]);
  });

  it("falls back to default ceiling height for boundary and invalid inputs", () => {
    assert.equal(ceilingHeightFromRoom({ height: 0.2 }), 3.85);   // boundary: not strictly > 0.2
    assert.equal(ceilingHeightFromRoom({ height: 0 }), 3.85);
    assert.equal(ceilingHeightFromRoom({ height: -1 }), 3.85);
    assert.equal(ceilingHeightFromRoom(null), 3.85);
    assert.equal(ceilingHeightFromRoom({}), 3.85);
  });

  it("computes ceiling height for valid room heights", () => {
    assert.equal(ceilingHeightFromRoom({ height: 3 }), 2.95);
    assert.equal(ceilingHeightFromRoom({ height: 5 }), 4.95);
    assert.equal(ceilingHeightFromRoom({ height: 0.3 }), 0.25); // just above the 0.2 threshold
  });

  it("truncates to MAX_CEILING_LIGHTS when given more than the max", () => {
    const tooMany = Array.from({ length: 15 }, (_, i) => ({ id: `light-${i}`, type: "panel" }));
    assert.equal(normalizeCeilingLights(tooMany).length, MAX_CEILING_LIGHTS);
  });

  it("duplicates a light with offset position and copy label", () => {
    const source = [createCeilingLight("panel", { id: "a" })];
    const result = duplicateCeilingLight(source, "a");
    assert.equal(result.length, 2);
    assert.notEqual(result[1].id, "a");
    assert.equal(result[1].label, "Ceiling panel copy");
    assert.equal(result[1].position[0], result[0].position[0] + 0.5);
    assert.equal(result[1].position[1], result[0].position[1]);
    assert.equal(result[1].position[2], result[0].position[2] + 0.5);
  });

  it("duplicateCeilingLight returns unchanged list when id not found", () => {
    const source = [createCeilingLight("panel", { id: "a" })];
    assert.equal(duplicateCeilingLight(source, "missing").length, 1);
  });

  it("duplicateCeilingLight returns unchanged list at MAX_CEILING_LIGHTS", () => {
    const source = Array.from({ length: MAX_CEILING_LIGHTS }, (_, i) =>
      createCeilingLight("panel", { id: `light-${i}` }),
    );
    assert.equal(duplicateCeilingLight(source, "light-0").length, MAX_CEILING_LIGHTS);
  });

  it("auto-distributes 1 light at room center", () => {
    const lights = autoDistributeCeilingLights(1, CEILING_LIGHT_TYPES.PANEL, { width: 12, depth: 12 });
    assert.equal(lights.length, 1);
    assert.deepEqual(lights[0].position, [0, 3.85, 0]);
    assert.equal(lights[0].label, "Panel 1");
    assert.equal(lights[0].type, CEILING_LIGHT_TYPES.PANEL);
  });

  it("auto-distributes 4 lights in a 2×2 grid", () => {
    const lights = autoDistributeCeilingLights(4, CEILING_LIGHT_TYPES.PANEL, { width: 12, depth: 12 });
    assert.equal(lights.length, 4);
    assert.ok(lights.every((l) => l.position[1] === 3.85));
    assert.equal(lights[0].position[0], -2);
    assert.equal(lights[0].position[2], -2);
    assert.equal(lights[1].position[0], 2);
    assert.equal(lights[1].position[2], -2);
    assert.equal(lights[2].position[0], -2);
    assert.equal(lights[2].position[2], 2);
    assert.equal(lights[3].position[0], 2);
    assert.equal(lights[3].position[2], 2);
    assert.equal(lights[0].label, "Panel 1");
    assert.equal(lights[3].label, "Panel 4");
  });

  it("auto-distributes spot lights with correct label prefix", () => {
    const lights = autoDistributeCeilingLights(2, CEILING_LIGHT_TYPES.SPOT, { width: 12, depth: 12 });
    assert.equal(lights[0].label, "Spotlight 1");
    assert.equal(lights[1].label, "Spotlight 2");
    assert.ok(lights.every((l) => l.type === CEILING_LIGHT_TYPES.SPOT));
  });

  it("autoDistributeCeilingLights clamps count to [1, MAX_CEILING_LIGHTS]", () => {
    assert.equal(autoDistributeCeilingLights(0, CEILING_LIGHT_TYPES.PANEL, {}).length, 1);
    assert.equal(
      autoDistributeCeilingLights(100, CEILING_LIGHT_TYPES.PANEL, {}).length,
      MAX_CEILING_LIGHTS,
    );
  });

  it("autoDistributeCeilingLights uses ceiling height from roomConfig", () => {
    const lights = autoDistributeCeilingLights(1, CEILING_LIGHT_TYPES.PANEL, { width: 20, depth: 10, height: 5 });
    assert.equal(lights[0].position[1], 4.95);
  });

  it("kelvinToHex returns a valid hex string", () => {
    assert.match(kelvinToHex(2700), /^#[0-9a-f]{6}$/);
    assert.match(kelvinToHex(6500), /^#[0-9a-f]{6}$/);
  });

  it("kelvinToHex produces correct warm-white at 2700 K", () => {
    assert.equal(kelvinToHex(2700), "#ffa757");
  });

  it("kelvinToHex produces correct cool-white at 6500 K", () => {
    assert.equal(kelvinToHex(6500), "#fffefa");
  });

  it("kelvinToHex clamps values outside [1000, 12000]", () => {
    assert.equal(kelvinToHex(500), kelvinToHex(1000));
    assert.equal(kelvinToHex(15000), kelvinToHex(12000));
  });
});
