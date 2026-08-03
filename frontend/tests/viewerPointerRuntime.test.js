import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const viewer = readFileSync(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");
const waypointNavigation = readFileSync(new URL("../src/showroom-v2/viewer/WaypointNavigation.jsx", import.meta.url), "utf8");
const waypointMarker = readFileSync(new URL("../src/showroom-v2/viewer/WaypointMarker.jsx", import.meta.url), "utf8");

test("viewer captures pointer gestures and cleans up global completion listeners", () => {
  assert.match(viewer, /onPointerDownCapture=\{beginPointerGesture\}/);
  assert.match(viewer, /window\.addEventListener\("pointermove"/);
  assert.match(viewer, /window\.addEventListener\("pointerup"/);
  assert.match(viewer, /window\.removeEventListener\("pointermove"/);
  assert.match(viewer, /window\.removeEventListener\("pointerup"/);
});

test("product activation consumes the tracked product gesture", () => {
  assert.match(viewer, /consumeActivation\(productPointerTarget\(placementId\)\)/);
});

test("free-roam center raycasting includes instanced placement proxies", () => {
  assert.match(viewer, /placement-proxy-\$\{placement\.id\}/);
});

test("waypoint activation consumes the tracked waypoint gesture", () => {
  assert.match(waypointNavigation, /pointerIntent=\{pointerIntent\}/);
  assert.match(waypointMarker, /consumeActivation\(waypointPointerTarget\(waypoint\.id\)\)/);
});
