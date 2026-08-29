import assert from "node:assert/strict";
import test from "node:test";
import {
  clampCameraDistanceToRoom,
  deriveExperienceRotationLimits,
  normalizeExperienceCameraSafety,
  resolveInitialExperienceCameraCollision,
  unwrapAzimuth,
} from "../src/canvas/experienceCameraSafety.js";

test("Experience camera safety defaults legacy rooms to automatic collision-aware rotation", () => {
  assert.deepEqual(normalizeExperienceCameraSafety(), {
    rotationMode: "auto",
    custom: { leftDegrees: 180, rightDegrees: 180, minPolarDegrees: 0, maxPolarDegrees: 88 },
  });
});

test("room collision keeps the camera in front of the first wall with product-scaled clearance", () => {
  assert.equal(clampCameraDistanceToRoom({ desiredDistance: 8, hitDistance: 5, productRadius: 2 }), 4.84);
  assert.equal(clampCameraDistanceToRoom({ desiredDistance: 4.84, hitDistance: 5, productRadius: 2 }), 4.84);
  assert.equal(clampCameraDistanceToRoom({ desiredDistance: 2, hitDistance: null, productRadius: 2 }), 2);
});

test("room readiness resolves the initial camera pose and zoom cap before the first interactive frame", () => {
  const collision = resolveInitialExperienceCameraCollision({
    desiredDistance: 7.29,
    hitDistance: 5.72,
    probeDistance: 8,
    productRadius: 1.6,
  });

  assert.ok(collision.safeDistance < 7.29);
  assert.ok(collision.maxDistance >= collision.safeDistance);
  assert.ok(collision.maxDistance < 8);
});

test("automatic rotation uses the safe arc containing home and free mode stays unrestricted", () => {
  const samples = Array.from({ length: 12 }, (_, index) => ({
    angle: -Math.PI + index * Math.PI / 6,
    safe: index >= 4 && index <= 8,
  }));
  const limits = deriveExperienceRotationLimits({ mode: "auto", homeAzimuth: 0, samples });
  assert.ok(Math.abs(limits.minAzimuth + Math.PI / 3) < 0.0001);
  assert.ok(Math.abs(limits.maxAzimuth - Math.PI / 3) < 0.0001);
  assert.equal(deriveExperienceRotationLimits({ mode: "free", homeAzimuth: 0, samples }), null);
});

test("automatic rotation does not snap to a nearby safe arc when the home view is blocked", () => {
  const samples = Array.from({ length: 12 }, (_, index) => ({
    angle: -Math.PI + index * Math.PI / 6,
    safe: index >= 4 && index <= 7,
  }));

  assert.equal(deriveExperienceRotationLimits({ mode: "auto", homeAzimuth: 2.8, samples }), null);
});

test("azimuth unwrapping remains continuous across the negative-positive pi seam", () => {
  assert.ok(unwrapAzimuth(-3.12, 3.12) > 3.12);
});

test("automatic safe arcs remain continuous when they cross the negative-positive pi seam", () => {
  const samples = Array.from({ length: 12 }, (_, index) => ({
    angle: -Math.PI + index * Math.PI / 6,
    safe: index <= 1 || index >= 10,
  }));
  samples.push({ angle: 3.12, safe: true });
  const limits = deriveExperienceRotationLimits({ mode: "auto", homeAzimuth: 3.12, samples });

  assert.ok(limits.minAzimuth < 2.2);
  assert.ok(limits.maxAzimuth > 3.6);
});
