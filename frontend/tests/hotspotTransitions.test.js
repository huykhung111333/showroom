import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { resolveEasing, resolveTransition } from "../src/canvas/hotspotTransitions.js";

const CTX = {
  startPos: new Vector3(3, 1, 0),
  startLook: new Vector3(0, 0, 0),
  targetPos: new Vector3(0, 1, 3),
  targetLook: new Vector3(0, 0, 0),
};

function sampleAt(preset, easingId, t) {
  const transition = resolveTransition(preset, easingId);
  const pos = new Vector3();
  const look = new Vector3();
  transition.sample(t, CTX, pos, look);
  return { pos, look };
}

test("the three animated presets trace different camera paths at t=0.5", () => {
  const orbit = sampleAt("smooth_orbit", "smooth", 0.5).pos;
  const dolly = sampleAt("dolly_in", "smooth", 0.5).pos;
  const fly = sampleAt("fly_in", "smooth", 0.5).pos;
  assert.ok(orbit.distanceTo(dolly) > 0.01, "orbit differs from dolly");
  assert.ok(orbit.distanceTo(fly) > 0.01, "orbit differs from fly");
  assert.ok(dolly.distanceTo(fly) > 0.01, "dolly differs from fly");
});

test("easingId changes the timing curve (different position at t=0.5)", () => {
  const linear = sampleAt("smooth_orbit", "linear", 0.5).pos;
  const back = sampleAt("smooth_orbit", "back", 0.5).pos;
  assert.ok(linear.distanceTo(back) > 0.01);
});

test("every animated preset arrives exactly at the target at t=1", () => {
  for (const preset of ["smooth_orbit", "dolly_in", "fly_in"]) {
    const { pos, look } = sampleAt(preset, "smooth", 1);
    assert.ok(pos.distanceTo(CTX.targetPos) < 1e-4, `${preset} position arrives`);
    assert.ok(look.distanceTo(CTX.targetLook) < 1e-4, `${preset} look arrives`);
  }
});

test("cut snaps straight to the target regardless of t", () => {
  const { pos, look } = sampleAt("cut", "smooth", 0);
  assert.ok(pos.distanceTo(CTX.targetPos) < 1e-6);
  assert.ok(look.distanceTo(CTX.targetLook) < 1e-6);
});

test("an unknown preset falls back to smooth_orbit", () => {
  const unknown = sampleAt("warp", "smooth", 0.5).pos;
  const orbit = sampleAt("smooth_orbit", "smooth", 0.5).pos;
  assert.ok(unknown.distanceTo(orbit) < 1e-9);
});

test("resolveEasing returns smooth for unknown ids and honors known ones", () => {
  assert.equal(resolveEasing("linear")(0.5), 0.5);
  assert.equal(typeof resolveEasing("nope"), "function");
  assert.equal(resolveEasing("nope")(0.5), resolveEasing("smooth")(0.5));
});
