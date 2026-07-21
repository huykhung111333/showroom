import assert from "node:assert/strict";
import test from "node:test";
import { sampleOrbitTrack } from "../src/camera-motion/cameraTrack.js";

const limits = { minDistance: 1, maxDistance: 5, minPolarAngle: 0.2, maxPolarAngle: 1.4 };

test("orbit track keeps every sampled intro pose inside controls limits", () => {
  const input = { startPosition: [0, -8, 0], endPosition: [8, 6, 2], startTarget: [0, 0, 0], endTarget: [0, 0.5, 0], limits };
  for (const hz of [60, 120]) for (let frame = 0; frame <= hz * 2; frame++) {
    const pose = sampleOrbitTrack({ ...input, t: frame / (hz * 2) });
    assert.ok(pose.spherical.radius >= limits.minDistance && pose.spherical.radius <= limits.maxDistance);
    assert.ok(pose.spherical.phi >= limits.minPolarAngle && pose.spherical.phi <= limits.maxPolarAngle);
  }
});

test("orbit track reaches requested target with a constrained end pose", () => {
  const pose = sampleOrbitTrack({ startPosition: [0, 2, 5], endPosition: [2, 1, 0.1], startTarget: [0, 0, 0], endTarget: [2, 1, 0], limits, t: 1 });
  assert.deepEqual(pose.target, [2, 1, 0]);
  assert.equal(pose.spherical.radius, limits.minDistance);
});
