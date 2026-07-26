import assert from "node:assert/strict";
import test from "node:test";

import {
  auditGuidedTourConfig,
  summarizeGuidedTourAudit,
} from "../src/lib/guidedTourMigrationAudit.js";

function hotspot(localId, overrides = {}) {
  return {
    localId,
    title: `Hotspot ${localId}`,
    marker: { position: [0, 0, 0] },
    ...overrides,
  };
}

function step(localId, hotspotId, overrides = {}) {
  return {
    localId,
    hotspotId,
    title: `Step ${localId}`,
    cameraPosition: [0, 1, 3],
    cameraTarget: [0, 0, 0],
    ...overrides,
  };
}

test("classifies a one-to-one tour as class A without exposing authored content", () => {
  const result = auditGuidedTourConfig({
    hotspots: [hotspot("hs-1"), hotspot("hs-2")],
    tour: { steps: [step("ts-1", "hs-1"), step("ts-2", "hs-2")] },
  });

  assert.equal(result.classification, "A");
  assert.equal(result.stepCount, 2);
  assert.equal(result.hotspotCount, 2);
  assert.deepEqual(result.blockers, []);
  assert.equal(JSON.stringify(result).includes("Step ts-1"), false);
});

test("classifies multiple steps targeting one hotspot as class B", () => {
  const result = auditGuidedTourConfig({
    hotspots: [hotspot("hs-1")],
    tour: { steps: [step("ts-1", "hs-1"), step("ts-2", "hs-1")] },
  });

  assert.equal(result.classification, "B");
  assert.deepEqual(result.blockers, [{ code: "DUPLICATE_HOTSPOT_TARGET", hotspotId: "hs-1", stepIndexes: [0, 1] }]);
});

test("classifies a camera-only step as class C", () => {
  const result = auditGuidedTourConfig({
    hotspots: [hotspot("hs-1")],
    tour: { steps: [step("ts-1", null)] },
  });

  assert.equal(result.classification, "C");
  assert.deepEqual(result.blockers, [{ code: "STEP_WITHOUT_HOTSPOT", stepIndex: 0, stepId: "ts-1" }]);
});

test("classifies broken references and invalid cameras as class D", () => {
  const result = auditGuidedTourConfig({
    hotspots: [hotspot("hs-1")],
    tour: {
      steps: [
        step("ts-1", "missing"),
        step("ts-2", "hs-1", { cameraPosition: "invalid" }),
      ],
    },
  });

  assert.equal(result.classification, "D");
  assert.deepEqual(result.blockers, [
    { code: "BROKEN_HOTSPOT_REFERENCE", hotspotId: "missing", stepIndex: 0, stepId: "ts-1" },
    { code: "INVALID_CAMERA", fields: ["cameraPosition"], stepIndex: 1, stepId: "ts-2" },
  ]);
});

test("classifies a config without tour steps as class E", () => {
  const result = auditGuidedTourConfig({ hotspots: [hotspot("hs-1")] });
  assert.equal(result.classification, "E");
  assert.deepEqual(result.blockers, []);
});

test("class D takes precedence when a config also contains class B or C conditions", () => {
  const result = auditGuidedTourConfig({
    hotspots: [hotspot("hs-1")],
    tour: {
      steps: [
        step("ts-1", "hs-1"),
        step("ts-2", "hs-1"),
        step("ts-3", null, { cameraTarget: "invalid" }),
      ],
    },
  });

  assert.equal(result.classification, "D");
});

test("flags hotspot action and visibility references to tour steps, including dangling ids", () => {
  const result = auditGuidedTourConfig({
    hotspots: [
      hotspot("hs-1", { action: { type: "play_tour_step", tourStepId: "ts-1" } }),
      hotspot("hs-2", { visibilityRule: { mode: "tour_step", tourStepId: "missing" } }),
    ],
    tour: { steps: [step("ts-1", "hs-1")] },
  });

  assert.deepEqual(result.hotspotTourStepReferences, [
    { hotspotId: "hs-1", kind: "action", tourStepId: "ts-1", dangling: false },
    { hotspotId: "hs-2", kind: "visibility", tourStepId: "missing", dangling: true },
  ]);
});

test("summarizes counts by classification and reference risk", () => {
  const summary = summarizeGuidedTourAudit([
    { productId: "p-a", source: "published", ...auditGuidedTourConfig({ hotspots: [hotspot("h")], tour: { steps: [step("s", "h")] } }) },
    { productId: "p-e", source: "draft", ...auditGuidedTourConfig({ hotspots: [] }) },
    { productId: "p-ref", source: "published", ...auditGuidedTourConfig({ hotspots: [hotspot("h", { action: { type: "play_tour_step", tourStepId: "missing" } })] }) },
  ]);

  assert.deepEqual(summary.classifications, { A: 1, B: 0, C: 0, D: 0, E: 2, M: 0 });
  assert.equal(summary.snapshots, 3);
  assert.equal(summary.hotspotTourStepReferences, 1);
  assert.equal(summary.danglingHotspotTourStepReferences, 1);
});

test("classifies a config with hotspotNavigation already enabled as class M, even with broken legacy tour steps", () => {
  const result = auditGuidedTourConfig({
    hotspotNavigation: { enabled: true },
    hotspots: [hotspot("hs-1")],
    tour: { steps: [step("ts-1", null), step("ts-2", "missing")] },
  });

  assert.equal(result.classification, "M");
  assert.equal(result.blockers.length, 2);
});

test("class M is not applied when hotspotNavigation.enabled is false or absent", () => {
  const disabled = auditGuidedTourConfig({
    hotspotNavigation: { enabled: false },
    hotspots: [hotspot("hs-1")],
    tour: { steps: [step("ts-1", "hs-1")] },
  });
  assert.equal(disabled.classification, "A");

  const absent = auditGuidedTourConfig({
    hotspots: [hotspot("hs-1")],
    tour: { steps: [step("ts-1", "hs-1")] },
  });
  assert.equal(absent.classification, "A");
});
