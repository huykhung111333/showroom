import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const {
  DEFAULT_NAVIGATION_CONFIG,
  MARKER_APPEARANCE_PRESETS,
  WAYPOINT_MARKER_SHAPES,
  getMarkerAppearancePreset,
  normalizeNavigationConfig,
  setNavigationMode,
  createWaypoint,
  addWaypoint,
  setEntryWaypoint,
  connectWaypoints,
  disconnectWaypoints,
  findReferencingWaypoints,
  removeWaypoint,
  updateWaypoint,
  analyzeWaypointGraph,
  resolveEasing,
  computeTransitionDurationMs,
  shortestAngleDeltaDeg,
  interpolateFacingYawDeg,
  interpolatePitchDeg,
  computeMarkerOpacity,
  shouldRenderMarkerGlow,
  shouldHideForOcclusion,
  yawPitchToDirection,
  clampPitchDeg,
} = await import("../src/showroom-v2/waypointNavigation.js");

describe("waypoint navigation config helpers", () => {
  it("normalizes a missing navigation config to the documented defaults", () => {
    const normalized = normalizeNavigationConfig(undefined);
    assert.equal(normalized.mode, "free_roam");
    assert.deepEqual(normalized.waypoints, []);
    assert.equal(normalized.easingId, "cinematic");
  });

  it("defaults marker appearance to a restrained orb with no room light", () => {
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerShape, WAYPOINT_MARKER_SHAPES.ORB);
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerColor, "#38bdf8");
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerLightIntensity, 0);
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerScale, 1);
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerOpacity, 0.9);
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerGlowIntensity, 0.45);
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerPulseIntensity, 0.08);
    // A closed set, like CEILING_LIGHT_TYPES — not freeform.
    assert.deepEqual(Object.values(WAYPOINT_MARKER_SHAPES), ["orb", "ring", "diamond"]);
  });

  it("resolves the restrained preset from its complete marker appearance", () => {
    const preset = getMarkerAppearancePreset({ ...MARKER_APPEARANCE_PRESETS.SUBTLE });
    assert.equal(preset, "subtle");
  });

  it("does not call a hand-tuned marker appearance a preset", () => {
    const preset = getMarkerAppearancePreset({ ...MARKER_APPEARANCE_PRESETS.STANDARD, markerGlowIntensity: 0.31 });
    assert.equal(preset, null);
  });

  it("normalizes a partial navigation config by filling in missing defaults", () => {
    const normalized = normalizeNavigationConfig({ mode: "guided_waypoints", waypoints: [{ id: "wp1" }] });
    assert.equal(normalized.mode, "guided_waypoints");
    assert.deepEqual(normalized.waypoints, [{ id: "wp1" }]);
    assert.equal(normalized.transitionSpeed, DEFAULT_NAVIGATION_CONFIG.transitionSpeed);
  });

  it("setNavigationMode changes only the mode field, preserving waypoints and settings", () => {
    const current = normalizeNavigationConfig({
      mode: "free_roam",
      waypoints: [{ id: "wp1" }],
      transitionSpeed: 9,
    });
    const next = setNavigationMode(current, "guided_waypoints");
    assert.equal(next.mode, "guided_waypoints");
    assert.deepEqual(next.waypoints, [{ id: "wp1" }]);
    assert.equal(next.transitionSpeed, 9);
  });

  it("setNavigationMode works from a completely missing navigation object", () => {
    const next = setNavigationMode(undefined, "guided_waypoints");
    assert.equal(next.mode, "guided_waypoints");
    assert.deepEqual(next.waypoints, []);
  });
});

describe("waypoint graph editing helpers", () => {
  it("createWaypoint generates a unique id and an empty connectsTo list", () => {
    const a = createWaypoint({ position: [1, 0, 2], facingYaw: 90, facingPitch: 15, label: "Door" });
    const b = createWaypoint({ position: [0, 0, 0] });
    assert.notEqual(a.id, b.id);
    assert.deepEqual(a.position, [1, 0, 2]);
    assert.equal(a.facingYaw, 90);
    assert.equal(a.facingPitch, 15);
    assert.equal(a.label, "Door");
    assert.equal(a.isEntry, false);
    assert.deepEqual(a.connectsTo, []);
  });

  it("addWaypoint appends to the list and auto-marks the first waypoint as entry", () => {
    let navigation = normalizeNavigationConfig({ mode: "guided_waypoints" });
    navigation = addWaypoint(navigation, { position: [0, 0, 0] });
    assert.equal(navigation.waypoints.length, 1);
    assert.equal(navigation.waypoints[0].isEntry, true);

    navigation = addWaypoint(navigation, { position: [2, 0, 0] });
    assert.equal(navigation.waypoints.length, 2);
    assert.equal(navigation.waypoints[1].isEntry, false);
    assert.equal(navigation.waypoints.filter((w) => w.isEntry).length, 1);
  });

  it("setEntryWaypoint unsets the previous entry so exactly one is ever true", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", isEntry: true, connectsTo: [] },
        { id: "b", isEntry: false, connectsTo: [] },
      ],
    });
    navigation = setEntryWaypoint(navigation, "b");
    assert.equal(navigation.waypoints.find((w) => w.id === "a").isEntry, false);
    assert.equal(navigation.waypoints.find((w) => w.id === "b").isEntry, true);
  });

  it("connectWaypoints writes both directions by default", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", connectsTo: [] },
        { id: "b", connectsTo: [] },
      ],
    });
    navigation = connectWaypoints(navigation, "a", "b");
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "a").connectsTo, ["b"]);
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "b").connectsTo, ["a"]);
  });

  it("connectWaypoints with oneWay only writes the forward direction", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", connectsTo: [] },
        { id: "b", connectsTo: [] },
      ],
    });
    navigation = connectWaypoints(navigation, "a", "b", { oneWay: true });
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "a").connectsTo, ["b"]);
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "b").connectsTo, []);
  });

  it("connectWaypoints does not duplicate an existing edge", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", connectsTo: ["b"] },
        { id: "b", connectsTo: ["a"] },
      ],
    });
    navigation = connectWaypoints(navigation, "a", "b");
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "a").connectsTo, ["b"]);
  });

  it("disconnectWaypoints removes both directions by default", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", connectsTo: ["b"] },
        { id: "b", connectsTo: ["a"] },
      ],
    });
    navigation = disconnectWaypoints(navigation, "a", "b");
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "a").connectsTo, []);
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "b").connectsTo, []);
  });

  it("findReferencingWaypoints returns every waypoint whose connectsTo includes the target", () => {
    const navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", connectsTo: ["c"] },
        { id: "b", connectsTo: ["c"] },
        { id: "c", connectsTo: [] },
      ],
    });
    const referencing = findReferencingWaypoints(navigation, "c");
    assert.deepEqual(referencing.map((w) => w.id).sort(), ["a", "b"]);
  });

  it("removeWaypoint deletes the waypoint and prunes dangling connectsTo references to it", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", connectsTo: ["b"] },
        { id: "b", connectsTo: ["a"] },
        { id: "c", connectsTo: ["b"] },
      ],
    });
    navigation = removeWaypoint(navigation, "b");
    assert.equal(navigation.waypoints.length, 2);
    assert.ok(!navigation.waypoints.some((w) => w.id === "b"));
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "a").connectsTo, []);
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "c").connectsTo, []);
  });

  it("removeWaypoint does not auto-promote a new entry when the removed waypoint was the entry", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", isEntry: true, connectsTo: ["b"] },
        { id: "b", isEntry: false, connectsTo: [] },
      ],
    });
    navigation = removeWaypoint(navigation, "a");
    assert.equal(navigation.waypoints.length, 1);
    assert.equal(navigation.waypoints[0].isEntry, false);
  });

  it("updateWaypoint shallow-merges a patch into the matching waypoint only", () => {
    let navigation = normalizeNavigationConfig({
      waypoints: [
        { id: "a", label: "Old", position: [0, 0, 0], connectsTo: [] },
        { id: "b", label: "Other", position: [1, 0, 1], connectsTo: [] },
      ],
    });
    navigation = updateWaypoint(navigation, "a", { label: "New" });
    assert.equal(navigation.waypoints.find((w) => w.id === "a").label, "New");
    assert.deepEqual(navigation.waypoints.find((w) => w.id === "a").position, [0, 0, 0]);
    assert.equal(navigation.waypoints.find((w) => w.id === "b").label, "Other");
  });
});

describe("waypoint graph analysis helpers", () => {
  it("reports a missing waypoint issue for an empty graph", () => {
    const analysis = analyzeWaypointGraph({ mode: "guided_waypoints", waypoints: [] });
    assert.equal(analysis.entryWaypoint, null);
    assert.equal(analysis.reachableCount, 0);
    assert.deepEqual(analysis.issues, ["missing_waypoints", "invalid_entry"]);
  });

  it("reports one valid entry and all reachable waypoints for a connected graph", () => {
    const analysis = analyzeWaypointGraph({
      waypoints: [
        { id: "a", isEntry: true, connectsTo: ["b"] },
        { id: "b", isEntry: false, connectsTo: ["a", "c"] },
        { id: "c", isEntry: false, connectsTo: [] },
      ],
    });
    assert.equal(analysis.entryWaypoint.id, "a");
    assert.equal(analysis.reachableCount, 3);
    assert.deepEqual(analysis.unreachableIds, []);
    assert.deepEqual(analysis.issues, []);
  });

  it("reports missing entry without marking every waypoint unreachable", () => {
    const analysis = analyzeWaypointGraph({
      waypoints: [
        { id: "a", isEntry: false, connectsTo: ["b"] },
        { id: "b", isEntry: false, connectsTo: [] },
      ],
    });
    assert.equal(analysis.entryWaypoint, null);
    assert.equal(analysis.entryWaypointCount, 0);
    assert.deepEqual(analysis.unreachableIds, []);
    assert.deepEqual(analysis.issues, ["invalid_entry"]);
  });

  it("reports unreachable waypoints from the entry", () => {
    const analysis = analyzeWaypointGraph({
      waypoints: [
        { id: "a", isEntry: true, connectsTo: ["b"] },
        { id: "b", isEntry: false, connectsTo: [] },
        { id: "c", isEntry: false, connectsTo: [] },
      ],
    });
    assert.equal(analysis.reachableCount, 2);
    assert.deepEqual(analysis.unreachableIds, ["c"]);
    assert.ok(analysis.issues.includes("unreachable_waypoints"));
  });

  it("reports unknown edge targets", () => {
    const analysis = analyzeWaypointGraph({
      waypoints: [
        { id: "a", isEntry: true, connectsTo: ["missing"] },
      ],
    });
    assert.deepEqual(analysis.invalidEdges, [{ fromId: "a", toId: "missing" }]);
    assert.ok(analysis.issues.includes("invalid_edges"));
  });

  it("flags waypoints placed outside the given movement bounds", () => {
    const bounds = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
    const analysis = analyzeWaypointGraph({
      waypoints: [
        { id: "a", isEntry: true, connectsTo: [], position: [0, 0, 0] },
        { id: "b", isEntry: false, connectsTo: [], position: [8, 0, 0] },
      ],
    }, bounds);
    assert.deepEqual(analysis.outOfBoundsIds, ["b"]);
    assert.ok(analysis.issues.includes("out_of_bounds"));
  });

  it("does not check bounds when none are supplied", () => {
    const analysis = analyzeWaypointGraph({
      waypoints: [{ id: "a", isEntry: true, connectsTo: [], position: [999, 0, 999] }],
    });
    assert.deepEqual(analysis.outOfBoundsIds, []);
    assert.ok(!analysis.issues.includes("out_of_bounds"));
  });
});

describe("waypoint transition math", () => {
  it("resolveEasing returns a function for every known easing id and falls back to cinematic for unknown ids", () => {
    for (const id of ["smooth", "ease_in_out", "cinematic", "snappy"]) {
      assert.equal(typeof resolveEasing(id), "function");
    }
    assert.equal(resolveEasing("not-a-real-easing")(0.5), resolveEasing("cinematic")(0.5));
  });

  it("computeTransitionDurationMs scales with distance but clamps to min/maxTransitionMs", () => {
    const navigation = normalizeNavigationConfig({ transitionSpeed: 2, minTransitionMs: 500, maxTransitionMs: 3000 });
    assert.equal(computeTransitionDurationMs(0.1, navigation), 500);
    assert.equal(computeTransitionDurationMs(2, navigation), 1000);
    assert.equal(computeTransitionDurationMs(100, navigation), 3000);
  });

  it("shortestAngleDeltaDeg takes the short way around the circle", () => {
    assert.equal(shortestAngleDeltaDeg(0, 90), 90);
    assert.equal(shortestAngleDeltaDeg(350, 10), 20);
    assert.equal(shortestAngleDeltaDeg(10, 350), -20);
    assert.equal(Math.abs(shortestAngleDeltaDeg(0, 180)), 180);
  });

  it("interpolateFacingYawDeg reaches exactly the destination yaw at t=1 regardless of sway", () => {
    const navigation = normalizeNavigationConfig({ headSwayIntensityDeg: 8, headSwayFrequency: 1 });
    assert.equal(interpolateFacingYawDeg(0, 90, 1, navigation), 90);
    assert.equal(interpolateFacingYawDeg(350, 10, 1, navigation), 10);
  });

  it("interpolateFacingYawDeg starts exactly at the source yaw at t=0", () => {
    const navigation = normalizeNavigationConfig({ headSwayIntensityDeg: 8, headSwayFrequency: 1 });
    assert.equal(interpolateFacingYawDeg(0, 90, 0, navigation), 0);
  });

  it("interpolateFacingYawDeg with zero sway intensity is a pure eased interpolation", () => {
    const navigation = normalizeNavigationConfig({ headSwayIntensityDeg: 0, easingId: "smooth" });
    const midpoint = interpolateFacingYawDeg(0, 90, 0.5, navigation);
    const expectedDelta = 90 * resolveEasing("smooth")(0.5);
    assert.ok(Math.abs(midpoint - expectedDelta) < 0.0001);
  });

  it("interpolatePitchDeg is a plain lerp with no wrap-around", () => {
    assert.equal(interpolatePitchDeg(-20, 40, 0), -20);
    assert.equal(interpolatePitchDeg(-20, 40, 1), 40);
    assert.equal(interpolatePitchDeg(-20, 40, 0.5), 10);
  });

  it("interpolatePitchDeg clamps t to [0, 1]", () => {
    assert.equal(interpolatePitchDeg(0, 30, -0.5), 0);
    assert.equal(interpolatePitchDeg(0, 30, 1.5), 30);
  });
});

describe("marker display option helpers", () => {
  it("keeps the grounded ring marker free of an additive glow halo", () => {
    assert.equal(shouldRenderMarkerGlow({ markerShape: WAYPOINT_MARKER_SHAPES.RING }), false);
  });

  it("retains the glow halo for elevated orb and diamond markers", () => {
    assert.equal(shouldRenderMarkerGlow({ markerShape: WAYPOINT_MARKER_SHAPES.ORB }), true);
    assert.equal(shouldRenderMarkerGlow({ markerShape: WAYPOINT_MARKER_SHAPES.DIAMOND }), true);
  });

  it("computeMarkerOpacity is fully opaque when distance fade is disabled, regardless of distance", () => {
    const navigation = normalizeNavigationConfig({ markerDistanceFadeEnabled: false, markerDistanceFadeRadius: 10 });
    assert.equal(computeMarkerOpacity(0, navigation), 1);
    assert.equal(computeMarkerOpacity(1000, navigation), 1);
  });

  it("computeMarkerOpacity is fully opaque within the inner band of the fade radius", () => {
    const navigation = normalizeNavigationConfig({ markerDistanceFadeEnabled: true, markerDistanceFadeRadius: 10 });
    assert.equal(computeMarkerOpacity(0, navigation), 1);
    assert.equal(computeMarkerOpacity(6, navigation), 1);
  });

  it("computeMarkerOpacity reaches exactly 0 at and beyond the fade radius", () => {
    const navigation = normalizeNavigationConfig({ markerDistanceFadeEnabled: true, markerDistanceFadeRadius: 10 });
    assert.equal(computeMarkerOpacity(10, navigation), 0);
    assert.equal(computeMarkerOpacity(50, navigation), 0);
  });

  it("computeMarkerOpacity fades linearly between the inner band and the radius", () => {
    const navigation = normalizeNavigationConfig({ markerDistanceFadeEnabled: true, markerDistanceFadeRadius: 10 });
    const midFade = computeMarkerOpacity(8.5, navigation);
    assert.ok(midFade > 0 && midFade < 1);
  });

  it("shouldHideForOcclusion never hides when behavior is always_visible", () => {
    assert.equal(shouldHideForOcclusion(10, 2, "always_visible"), false);
  });

  it("shouldHideForOcclusion hides when something closer than the marker blocks the view", () => {
    assert.equal(shouldHideForOcclusion(10, 4, "hide_when_occluded"), true);
  });

  it("shouldHideForOcclusion does not hide when nothing blocks the view (no hit)", () => {
    assert.equal(shouldHideForOcclusion(10, null, "hide_when_occluded"), false);
  });

  it("shouldHideForOcclusion does not hide for a hit at essentially the marker's own distance", () => {
    assert.equal(shouldHideForOcclusion(10, 9.98, "hide_when_occluded"), false);
  });
});

describe("free-look direction math", () => {
  it("yawPitchToDirection(0, 0) faces -Z, matching yawDegreesToDirection(0)", () => {
    const [x, y, z] = yawPitchToDirection(0, 0);
    assert.ok(Math.abs(x) < 1e-9);
    assert.ok(Math.abs(y) < 1e-9);
    assert.ok(Math.abs(z - -1) < 1e-9);
  });

  it("yawPitchToDirection(90, 0) faces +X, matching yawDegreesToDirection(90)", () => {
    const [x, y, z] = yawPitchToDirection(90, 0);
    assert.ok(Math.abs(x - 1) < 1e-9);
    assert.ok(Math.abs(y) < 1e-9);
    assert.ok(Math.abs(z) < 1e-9);
  });

  it("yawPitchToDirection(0, 90) faces straight up", () => {
    const [x, y, z] = yawPitchToDirection(0, 90);
    assert.ok(Math.abs(x) < 1e-9);
    assert.ok(Math.abs(y - 1) < 1e-9);
    assert.ok(Math.abs(z) < 1e-9);
  });

  it("yawPitchToDirection(0, -90) faces straight down", () => {
    const [, y] = yawPitchToDirection(0, -90);
    assert.ok(Math.abs(y - -1) < 1e-9);
  });

  it("yawPitchToDirection always returns a unit vector", () => {
    const [x, y, z] = yawPitchToDirection(37, -22);
    const length = Math.hypot(x, y, z);
    assert.ok(Math.abs(length - 1) < 1e-9);
  });

  it("clampPitchDeg keeps values within the look-up/look-down limit", () => {
    assert.equal(clampPitchDeg(0), 0);
    assert.equal(clampPitchDeg(45), 45);
    assert.equal(clampPitchDeg(200), 85);
    assert.equal(clampPitchDeg(-200), -85);
  });
});
