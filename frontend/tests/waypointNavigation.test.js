import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const {
  DEFAULT_NAVIGATION_CONFIG,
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

describe("waypoint graph editing helpers", () => {
  it("createWaypoint generates a unique id and an empty connectsTo list", () => {
    const a = createWaypoint({ position: [1, 0, 2], facingYaw: 90, label: "Door" });
    const b = createWaypoint({ position: [0, 0, 0] });
    assert.notEqual(a.id, b.id);
    assert.deepEqual(a.position, [1, 0, 2]);
    assert.equal(a.facingYaw, 90);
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
