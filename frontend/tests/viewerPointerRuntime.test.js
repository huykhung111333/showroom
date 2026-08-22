import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const viewer = readFileSync(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");
const showroomScene = readFileSync(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");
const waypointNavigation = readFileSync(new URL("../src/showroom-v2/viewer/WaypointNavigation.jsx", import.meta.url), "utf8");
const waypointMarker = readFileSync(new URL("../src/showroom-v2/viewer/WaypointMarker.jsx", import.meta.url), "utf8");

test("viewer captures pointer gestures and cleans up global completion listeners", () => {
  assert.match(viewer, /onPointerDownCapture=\{beginPointerGesture\}/);
  assert.match(viewer, /window\.addEventListener\("pointermove"/);
  assert.match(viewer, /window\.addEventListener\("pointerup"/);
  assert.match(viewer, /window\.addEventListener\("lostpointercapture"/);
  assert.match(viewer, /window\.removeEventListener\("pointermove"/);
  assert.match(viewer, /window\.removeEventListener\("pointerup"/);
  assert.match(viewer, /window\.removeEventListener\("lostpointercapture"/);
});

test("product activation consumes the tracked product gesture", () => {
  assert.match(viewer, /consumeActivation\(productPointerTarget\(placementId\)\)/);
});

test("free-roam center raycasting indexes instanced placement proxies and samples at a bounded rate", () => {
  assert.match(viewer, /raycastTargetsByPlacementRef/);
  assert.match(viewer, /createViewerSpatialIndex/);
  assert.match(viewer, /queryViewerSpatialIndex/);
  assert.match(viewer, /1000\s*\/\s*15/);
  assert.match(viewer, /onPlacementObjectRef=/);
  assert.match(viewer, /placementHitProxy/);
});

test("viewer delegates pointer hit-tests to simple placement proxies instead of every model mesh", () => {
  assert.match(showroomScene, /<ImagePlane\s+disableRaycast\s+highlighted=/);
  assert.match(showroomScene, /<Model\s+disableRaycast\s+highlighted=/);
});

test("viewer pauses its background render loop while a product surface is open", () => {
  assert.match(viewer, /frameloop=\{activePlacementId \|\| productListOpen \? "demand" : "always"\}/);
});

test("waypoint activation consumes the tracked waypoint gesture", () => {
  assert.match(waypointNavigation, /pointerIntent=\{pointerIntent\}/);
  assert.match(waypointMarker, /consumeActivation\(waypointPointerTarget\(waypoint\.id\)\)/);
});
