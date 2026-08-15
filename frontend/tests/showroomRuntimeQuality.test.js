import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createRendererQualityGovernor, updateRendererQualityGovernor } from "../src/quality/showroomRuntimeQuality.js";

test("renderer governor only downgrades after sustained p95 frame-time pressure", () => {
  let state = createRendererQualityGovernor("high");
  state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 40, active: true });
  state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 38, active: true });
  assert.equal(state.tier, "high");
  state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 36, active: true });
  assert.equal(state.tier, "balanced");
  assert.equal(state.reason, "sustained_frame_pressure");
});

test("idle or healthy windows clear pressure and governor never upgrades", () => {
  let state = createRendererQualityGovernor("balanced");
  state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 50, active: true });
  state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 10, active: false });
  assert.equal(state.overBudgetWindows, 0);
  for (let index = 0; index < 10; index += 1) {
    state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 8, active: true });
  }
  assert.equal(state.tier, "balanced");
});

test("constrained is the monotonic floor", () => {
  let state = createRendererQualityGovernor("constrained");
  for (let index = 0; index < 6; index += 1) {
    state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 80, active: true });
  }
  assert.equal(state.tier, "constrained");
});

test("renderer governor enforces cooldown between consecutive downgrades", () => {
  let state = createRendererQualityGovernor("high");
  for (let index = 0; index < 3; index += 1) {
    state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 80, active: true }, { now: 1_000, cooldownMs: 30_000 });
  }
  assert.equal(state.tier, "balanced");
  for (let index = 0; index < 3; index += 1) {
    state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 80, active: true }, { now: 20_000, cooldownMs: 30_000 });
  }
  assert.equal(state.tier, "balanced");
  for (let index = 0; index < 3; index += 1) {
    state = updateRendererQualityGovernor(state, { p95FrameTimeMs: 80, active: true }, { now: 31_001, cooldownMs: 30_000 });
  }
  assert.equal(state.tier, "constrained");
});

test("viewer does not recreate the governor when its own downgrade updates renderer tier", async () => {
  const source = await readFile(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");
  const governorComponent = source.slice(
    source.indexOf("function RendererQualityGovernor"),
    source.indexOf("function isGuidedWaypointsMode"),
  );
  assert.doesNotMatch(governorComponent, /createRendererQualityGovernor\(initialTier\)[\s\S]*useEffect/);
});
