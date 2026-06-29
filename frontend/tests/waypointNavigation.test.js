import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const {
  DEFAULT_NAVIGATION_CONFIG,
  normalizeNavigationConfig,
  setNavigationMode,
} = await import("../src/showroom-v2/waypointNavigation.js");

describe("waypoint navigation config helpers", () => {
  it("normalizes a missing navigation config to the documented defaults", () => {
    const normalized = normalizeNavigationConfig(undefined);
    assert.equal(normalized.mode, "free_roam");
    assert.deepEqual(normalized.waypoints, []);
    assert.equal(normalized.easingId, "cinematic");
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
