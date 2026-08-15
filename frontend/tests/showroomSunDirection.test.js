import assert from "node:assert/strict";
import test from "node:test";
import {
  createSunDirectionPatch,
  resolveExteriorSunPosition,
  sunAnglesFromDirectionalLight,
  sunPositionFromAngles,
} from "../src/showroom-v2/sunDirection.js";

test("sun angles place the directional source relative to its authored target", () => {
  const position = sunPositionFromAngles({
    azimuthDegrees: 90,
    elevationDegrees: 30,
    target: [1, 2, 3],
    distance: 10,
  });

  assert.deepEqual(position.map((value) => Number(value.toFixed(4))), [9.6603, 7, 3]);
});

test("sun angle controls round-trip the existing directional vector", () => {
  const sun = sunAnglesFromDirectionalLight([5, 10, 5], [0, 0, 0]);

  assert.equal(Math.round(sun.azimuthDegrees), 45);
  assert.equal(Math.round(sun.elevationDegrees), 55);
  assert.equal(Number(sun.distance.toFixed(4)), Number(Math.sqrt(150).toFixed(4)));
});

test("editing a sun angle preserves target and distance while opting into exterior sync", () => {
  const patch = createSunDirectionPatch({
    dirPosition: [5, 10, 5],
    dirTarget: [0, 0, 0],
  }, {
    azimuthDegrees: 315,
    elevationDegrees: 22,
  });

  assert.deepEqual(patch.sun, { syncExterior: true });
  assert.equal(Number(Math.hypot(...patch.dirPosition).toFixed(4)), Number(Math.sqrt(150).toFixed(4)));
  assert.ok(patch.dirPosition[0] < 0);
  assert.ok(patch.dirPosition[2] > 0);
});

test("manual sun direction input clamps elevation and ignores incomplete values", () => {
  const source = { dirPosition: [5, 10, 5], dirTarget: [0, 0, 0] };
  const belowRange = createSunDirectionPatch(source, { azimuthDegrees: 90, elevationDegrees: -10 });
  const aboveRange = createSunDirectionPatch(source, { azimuthDegrees: 90, elevationDegrees: 100 });
  const incomplete = createSunDirectionPatch(source, { azimuthDegrees: "", elevationDegrees: "" });

  assert.equal(Math.round(sunAnglesFromDirectionalLight(belowRange.dirPosition).elevationDegrees), 5);
  assert.equal(Math.round(sunAnglesFromDirectionalLight(aboveRange.dirPosition).elevationDegrees), 85);
  assert.equal(Math.round(sunAnglesFromDirectionalLight(incomplete.dirPosition).azimuthDegrees), 45);
  assert.equal(Math.round(sunAnglesFromDirectionalLight(incomplete.dirPosition).elevationDegrees), 55);
});

test("only opted-in showrooms replace the exterior fallback sun while retaining the world light direction", () => {
  const fallback = [40, 55, -30];
  assert.deepEqual(
    resolveExteriorSunPosition({ dirPosition: [10, 0, 0], dirTarget: [0, 0, 0] }, fallback),
    fallback,
  );
  assert.deepEqual(
    resolveExteriorSunPosition({
      dirPosition: [10, 0, 0],
      dirTarget: [0, 0, 0],
      sun: { syncExterior: true },
    }, fallback).map((value) => Number(value.toFixed(4))),
    [10, 0, 0],
  );
});
