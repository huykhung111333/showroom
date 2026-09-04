import assert from "node:assert/strict";
import test from "node:test";
import { createCameraMotionState, reduceCameraMotion } from "../src/camera-motion/cameraMotionState.js";
import { createCameraMotionRuntime, resolveCameraMotionMaxDistance } from "../src/camera-motion/cameraMotionRuntime.js";

test("user interaction cancels programmatic motion and blocks new motion until it ends", () => {
  let state = reduceCameraMotion(createCameraMotionState(), { type: "START", kind: "intro", requestId: "i1", track: {} });
  state = reduceCameraMotion(state, { type: "USER_START", inputType: "pointer" });
  assert.equal(state.mode, "userInteract");
  assert.equal(state.cancelReason, "user:pointer");
  assert.equal(reduceCameraMotion(state, { type: "START", kind: "reset", requestId: "r1", track: {} }), state);
  state = reduceCameraMotion(state, { type: "USER_END" });
  assert.equal(state.mode, "idle");
});

test("reset replaces focus and focus replaces intro", () => {
  let state = reduceCameraMotion(createCameraMotionState(), { type: "START", kind: "intro", requestId: "i1", track: {} });
  state = reduceCameraMotion(state, { type: "START", kind: "hotspotFocus", requestId: "f1", track: {} });
  assert.equal(state.mode, "hotspotFocus");
  state = reduceCameraMotion(state, { type: "START", kind: "reset", requestId: "r1", track: {} });
  assert.equal(state.mode, "reset");
  assert.equal(reduceCameraMotion(state, { type: "START", kind: "intro", requestId: "i2", track: {} }), state);
});

test("stale completion cannot finish the current request", () => {
  let state = reduceCameraMotion(createCameraMotionState(), { type: "START", kind: "intro", requestId: "i1", track: {} });
  state = reduceCameraMotion(state, { type: "START", kind: "intro", requestId: "i2", track: {} });
  assert.equal(reduceCameraMotion(state, { type: "COMPLETE", requestId: "i1" }), state);
  assert.equal(reduceCameraMotion(state, { type: "COMPLETE", requestId: "i2" }).mode, "idle");
});

test("runtime exposes one imperative ownership contract", () => {
  const transitions = [];
  const runtime = createCameraMotionRuntime((state) => transitions.push(state.mode));
  runtime.start({ kind: "intro", requestId: "intro-1" });
  assert.equal(runtime.getTransitionState().mode, "intro");
  runtime.start({ kind: "hotspotFocus", requestId: "focus-1" });
  assert.equal(runtime.getTransitionState().requestId, "focus-1");
  runtime.beginUserInteraction("wheel");
  assert.equal(runtime.getTransitionState().mode, "userInteract");
  runtime.endUserInteraction();
  assert.equal(runtime.getTransitionState().mode, "idle");
  runtime.reset({ requestId: "reset-1" });
  runtime.cancel("unmount");
  assert.equal(runtime.getTransitionState().cancelReason, "unmount");
  assert.ok(transitions.includes("hotspotFocus"));
});

test("wheel zoom adopts the active Experience collision cap instead of chasing the configured maximum", () => {
  assert.equal(resolveCameraMotionMaxDistance({ maxDistance: 12, userData: { experienceCameraMaxDistance: 4.84 } }), 4.84);
  assert.equal(resolveCameraMotionMaxDistance({ maxDistance: 12, userData: {} }), 12);
  assert.equal(resolveCameraMotionMaxDistance({ maxDistance: 12, userData: { experienceCameraMaxDistance: 20 } }), 12);
});
