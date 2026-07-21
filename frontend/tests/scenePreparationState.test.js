import assert from "node:assert/strict";
import test from "node:test";
import { createScenePreparationState, reduceScenePreparation } from "../src/scene-preparation/scenePreparationState.js";

const manifest = [
  { id: "model", required: true, canDegrade: false },
  { id: "environment", required: true, canDegrade: true },
];

test("scene readiness only follows its explicit generation manifest", () => {
  let state = createScenePreparationState("g1", manifest);
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "unrelated" });
  assert.equal(state.status, "loading");
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "model" });
  assert.equal(state.status, "loading");
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "environment" });
  assert.equal(state.status, "assembled");
});

test("stale generation events cannot mutate the current scene", () => {
  const state = createScenePreparationState("g2", manifest);
  assert.equal(reduceScenePreparation(state, { type: "RESOURCE_FAILED", generation: "g1", id: "model" }), state);
});

test("HDR failure degrades while model failure fails", () => {
  let degraded = createScenePreparationState("g1", manifest);
  degraded = reduceScenePreparation(degraded, { type: "RESOURCE_READY", generation: "g1", id: "model" });
  degraded = reduceScenePreparation(degraded, { type: "RESOURCE_FAILED", generation: "g1", id: "environment", reason: "HDR_LOAD" });
  degraded = reduceScenePreparation(degraded, { type: "PREPARING", generation: "g1" });
  degraded = reduceScenePreparation(degraded, { type: "PREPARED", generation: "g1", result: "ready" });
  assert.equal(degraded.status, "degraded");

  const failed = reduceScenePreparation(createScenePreparationState("g1", manifest), {
    type: "RESOURCE_FAILED", generation: "g1", id: "model", reason: "MODEL_LOAD",
  });
  assert.equal(failed.status, "failed");
});

test("renderer timeout completes as degraded instead of hanging", () => {
  let state = createScenePreparationState("g1", [{ id: "model", required: true, canDegrade: false }]);
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "model" });
  state = reduceScenePreparation(state, { type: "PREPARING", generation: "g1" });
  state = reduceScenePreparation(state, { type: "PREPARED", generation: "g1", result: "timeout" });
  assert.equal(state.status, "degraded");
});
