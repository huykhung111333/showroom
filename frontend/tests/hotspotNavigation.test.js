import assert from "node:assert/strict";
import test from "node:test";

import {
  adaptLegacyTourToHotspotNavigation,
  getHotspotNavigationIndex,
  getHotspotNavigationTargetIndex,
  listHotspotNavigationEntries,
  resolveHotspotNavigationRuntime,
} from "../src/viewer/hotspotNavigation.js";

function hotspot(localId, displayOrder, overrides = {}) {
  return { localId, displayOrder, title: localId, ...overrides };
}

test("orders eligible hotspots by displayOrder and keeps source order for ties", () => {
  const hotspots = [
    hotspot("hs-c", 2),
    hotspot("hs-a", 1),
    hotspot("hs-b", 1),
    hotspot("hs-unordered", undefined),
  ];

  assert.deepEqual(
    listHotspotNavigationEntries(hotspots).map((entry) => entry.localId),
    ["hs-a", "hs-b", "hs-c", "hs-unordered"],
  );
});

test("lets runtime visibility decide which hotspots are navigation-eligible", () => {
  const hotspots = [hotspot("visible", 0), hotspot("hidden", 1)];
  const result = listHotspotNavigationEntries(hotspots, {
    isEligible: (entry) => entry.localId !== "hidden",
  });
  assert.deepEqual(result.map((entry) => entry.localId), ["visible"]);
});

test("does not mutate the source hotspots", () => {
  const hotspots = [hotspot("later", 2), hotspot("first", 1)];
  const before = structuredClone(hotspots);
  listHotspotNavigationEntries(hotspots);
  assert.deepEqual(hotspots, before);
});

test("resolves active index by localId or published id and returns -1 when deleted", () => {
  const entries = [hotspot("local-1", 0, { id: "db-1" }), hotspot("local-2", 1)];
  assert.equal(getHotspotNavigationIndex(entries, "local-1"), 0);
  assert.equal(getHotspotNavigationIndex(entries, "db-1"), 0);
  assert.equal(getHotspotNavigationIndex(entries, "deleted"), -1);
  assert.equal(getHotspotNavigationIndex([], "anything"), -1);
});

test("calculates bounded Previous and Next targets", () => {
  assert.equal(getHotspotNavigationTargetIndex(0, -1, 3), 0);
  assert.equal(getHotspotNavigationTargetIndex(0, 1, 3), 1);
  assert.equal(getHotspotNavigationTargetIndex(2, 1, 3), 2);
  assert.equal(getHotspotNavigationTargetIndex(-1, 1, 3), 0);
  assert.equal(getHotspotNavigationTargetIndex(0, 1, 0), -1);
  assert.equal(getHotspotNavigationTargetIndex(0, 1, 1), 0);
});

test("adapts a one-to-one legacy tour without mutating persisted data", () => {
  const config = {
    hotspots: [hotspot("hs-1", 9, { focus: { enabled: false }, description: "Hotspot body" })],
    tour: {
      steps: [{
        localId: "ts-1",
        hotspotId: "hs-1",
        order: 0,
        title: "Tour title",
        description: "Tour body",
        cameraPosition: [1, 2, 3],
        cameraTarget: [0, 1, 0],
        transitionPreset: "fly_in",
        duration: 2400,
      }],
    },
  };
  const before = structuredClone(config);
  const result = adaptLegacyTourToHotspotNavigation(config);

  assert.equal(result.status, "compatible");
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].localId, "hs-1");
  assert.equal(result.entries[0].displayOrder, 0);
  assert.equal(result.entries[0].title, "Tour title");
  assert.equal(result.entries[0].description, "Tour body");
  assert.deepEqual(result.entries[0].focus, {
    enabled: true,
    cameraPosition: [1, 2, 3],
    target: [0, 1, 0],
    transitionPreset: "fly_in",
    easingId: "smooth",
    durationMs: 2400,
  });
  assert.deepEqual(config, before);
});

test("falls unsupported pan_across back to smooth_orbit with a diagnostic", () => {
  const result = adaptLegacyTourToHotspotNavigation({
    hotspots: [hotspot("hs-1", 0)],
    tour: { steps: [{
      localId: "ts-1",
      hotspotId: "hs-1",
      cameraPosition: [0, 1, 3],
      cameraTarget: [0, 0, 0],
      transitionPreset: "pan_across",
      duration: 800,
    }] },
  });

  assert.equal(result.status, "compatible");
  assert.equal(result.entries[0].focus.transitionPreset, "smooth_orbit");
  assert.deepEqual(result.diagnostics, [{
    code: "UNSUPPORTED_TRANSITION_PRESET",
    fallback: "smooth_orbit",
    preset: "pan_across",
    stepId: "ts-1",
  }]);
});

test("rejects ambiguous or invalid legacy tours instead of partially adapting them", () => {
  const baseHotspot = hotspot("hs-1", 0);
  const duplicate = adaptLegacyTourToHotspotNavigation({
    hotspots: [baseHotspot],
    tour: { steps: [
      { localId: "one", hotspotId: "hs-1", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] },
      { localId: "two", hotspotId: "hs-1", cameraPosition: [1, 1, 3], cameraTarget: [0, 0, 0] },
    ] },
  });
  const cameraOnly = adaptLegacyTourToHotspotNavigation({
    hotspots: [baseHotspot],
    tour: { steps: [{ localId: "one", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] }] },
  });
  const broken = adaptLegacyTourToHotspotNavigation({
    hotspots: [baseHotspot],
    tour: { steps: [{ localId: "one", hotspotId: "missing", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] }] },
  });

  assert.equal(duplicate.status, "incompatible");
  assert.equal(cameraOnly.status, "incompatible");
  assert.equal(broken.status, "incompatible");
  assert.deepEqual(duplicate.entries, []);
  assert.deepEqual(cameraOnly.entries, []);
  assert.deepEqual(broken.entries, []);
});

test("returns no-tour without adapting an empty legacy tour", () => {
  assert.deepEqual(adaptLegacyTourToHotspotNavigation({ hotspots: [] }), {
    status: "no-tour",
    entries: [],
    diagnostics: [],
  });
});

test("selects explicit hotspot navigation before the legacy adapter", () => {
  const config = {
    hotspotNavigation: { enabled: true, showNumbers: true },
    hotspots: [hotspot("hs-1", 0)],
    tour: { enabled: true, steps: [{ localId: "ts-1", hotspotId: "hs-1" }] },
  };
  const result = resolveHotspotNavigationRuntime(config);
  assert.equal(result.mode, "new");
  assert.equal(result.entries.length, 1);
  assert.equal(result.showNumbers, true);
});

test("uses the legacy adapter only for compatible tours when the switch is absent", () => {
  const compatible = resolveHotspotNavigationRuntime({
    hotspots: [hotspot("hs-1", 0)],
    tour: { enabled: true, steps: [{
      localId: "ts-1",
      hotspotId: "hs-1",
      cameraPosition: [0, 1, 3],
      cameraTarget: [0, 0, 0],
    }] },
  });
  const incompatible = resolveHotspotNavigationRuntime({
    hotspots: [],
    tour: { enabled: true, steps: [{ localId: "ts-1", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] }] },
  });
  assert.equal(compatible.mode, "legacy-adapter");
  assert.equal(incompatible.mode, "legacy");
});

test("runtime kill switch and explicit disabled config preserve the legacy path", () => {
  const config = { hotspotNavigation: { enabled: true }, hotspots: [hotspot("hs-1", 0)] };
  assert.equal(resolveHotspotNavigationRuntime(config, { disabled: true }).mode, "legacy");
  assert.equal(resolveHotspotNavigationRuntime({ ...config, hotspotNavigation: { enabled: false } }).mode, "legacy");
});
