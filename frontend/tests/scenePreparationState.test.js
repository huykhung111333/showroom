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

test("a never-settling model resource times out to a fatal terminal state", () => {
  let state = createScenePreparationState("g1", [{ id: "model", required: true, canDegrade: false }]);
  state = reduceScenePreparation(state, { type: "RESOURCE_TIMEOUT", generation: "g1", id: "model", reason: "timeout" });
  assert.equal(state.status, "failed");
  assert.equal(state.result, "timeout");
});

test("retry increments the resource attempt and reopens the generation", () => {
  const solo = [{ id: "model", required: true, canDegrade: false }];
  let state = createScenePreparationState("g1", solo);
  state = reduceScenePreparation(state, { type: "RESOURCE_TIMEOUT", generation: "g1", id: "model", attemptId: 0, reason: "timeout" });
  assert.equal(state.status, "failed");

  state = reduceScenePreparation(state, { type: "RETRY", generation: "g1", id: "model" });
  assert.equal(state.status, "loading");
  assert.equal(state.attempts.model, 1);
  assert.equal(state.resources.model, undefined);
});

test("a late success from a superseded attempt cannot resurrect the resource", () => {
  const solo = [{ id: "model", required: true, canDegrade: false }];
  let state = createScenePreparationState("g1", solo);
  state = reduceScenePreparation(state, { type: "RESOURCE_TIMEOUT", generation: "g1", id: "model", attemptId: 0, reason: "timeout" });
  state = reduceScenePreparation(state, { type: "RETRY", generation: "g1", id: "model" });
  assert.equal(state.status, "loading");

  const beforeLateEvent = state;
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "model", attemptId: 0 });
  assert.equal(state, beforeLateEvent, "the old attempt's late success must be ignored entirely");
  assert.equal(state.status, "loading");

  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "model", attemptId: 1 });
  assert.equal(state.status, "assembled");
});

test("an earlier attempt cannot overwrite a newer attempt's failure with success", () => {
  const solo = [{ id: "model", required: true, canDegrade: false }];
  let state = createScenePreparationState("g1", solo);
  state = reduceScenePreparation(state, { type: "RETRY", generation: "g1", id: "model" });
  state = reduceScenePreparation(state, { type: "RESOURCE_FAILED", generation: "g1", id: "model", attemptId: 1, reason: "MODEL_LOAD" });
  assert.equal(state.status, "failed");

  const beforeStaleSuccess = state;
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "model", attemptId: 0 });
  assert.equal(state, beforeStaleSuccess);
  assert.equal(state.status, "failed");
});

test("retrying a degradable resource clears its degraded reason until it resettles", () => {
  let state = createScenePreparationState("g1", manifest);
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "model" });
  state = reduceScenePreparation(state, { type: "RESOURCE_FAILED", generation: "g1", id: "environment", reason: "HDR_LOAD" });
  assert.equal(state.status, "assembled");
  assert.equal(state.degradedReasons.environment, "HDR_LOAD");

  state = reduceScenePreparation(state, { type: "RETRY", generation: "g1", id: "environment" });
  assert.equal(state.status, "loading");
  assert.equal(state.degradedReasons.environment, undefined);

  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "environment", attemptId: 1 });
  assert.equal(state.status, "assembled");
  assert.equal(Object.keys(state.degradedReasons).length, 0);
});

test("RESET replaces the state outright regardless of the previous generation", () => {
  let state = createScenePreparationState("g1", manifest);
  state = reduceScenePreparation(state, { type: "RESOURCE_READY", generation: "g1", id: "model" });
  assert.equal(state.status, "loading");

  state = reduceScenePreparation(state, { type: "RESET", generation: "g2", manifest });
  assert.equal(state.generation, "g2");
  assert.equal(state.status, "loading");
  assert.equal(Object.keys(state.resources).length, 0);
});

test("switching A -> B -> A creates independent generations with no cross-talk", () => {
  let stateA1 = createScenePreparationState("A", manifest);
  stateA1 = reduceScenePreparation(stateA1, { type: "RESOURCE_READY", generation: "A", id: "model" });
  stateA1 = reduceScenePreparation(stateA1, { type: "RESOURCE_READY", generation: "A", id: "environment" });
  assert.equal(stateA1.status, "assembled");

  let stateB = createScenePreparationState("B", manifest);
  const staleAEvent = reduceScenePreparation(stateB, { type: "RESOURCE_READY", generation: "A", id: "model" });
  assert.equal(staleAEvent, stateB, "a stale A-generation event must not touch B's state");

  stateB = reduceScenePreparation(stateB, { type: "RESOURCE_FAILED", generation: "B", id: "model", reason: "MODEL_LOAD" });
  assert.equal(stateB.status, "failed");

  const stateA2 = createScenePreparationState("A", manifest);
  assert.equal(stateA2.status, "loading", "reusing generation id \"A\" starts a fresh, untainted state");
  assert.notEqual(stateA2.resources.model, "ready");
});
