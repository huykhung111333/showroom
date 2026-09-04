import assert from "node:assert/strict";
import test from "node:test";
import { resolveReadinessIssueTarget } from "../src/admin/showroom-editor/publishReadiness.js";

const config = {
  placements: [{ id: "placement-a" }],
  roomConfig: {
    navigation: { waypoints: [{ id: "waypoint-a" }] },
  },
  lightingConfig: {
    ceilingLights: [{ id: "ceiling-a" }],
    localLights: [{ id: "local-a" }],
  },
};

test("publish readiness issues route to the exact editable entity where possible", () => {
  assert.deepEqual(resolveReadinessIssueTarget({ field: "placements.0.assetId" }, config), { type: "placement", id: "placement-a" });
  assert.deepEqual(resolveReadinessIssueTarget({ field: "placements[0].assetId" }, config), { type: "placement", id: "placement-a" });
  assert.deepEqual(resolveReadinessIssueTarget({ field: "roomConfig.navigation.waypoints[0].position" }, config), { type: "waypoint", id: "waypoint-a" });
  assert.deepEqual(resolveReadinessIssueTarget({ field: "lightingConfig.ceilingLights[0].intensity" }, config), { type: "ceiling_light", id: "ceiling-a" });
  assert.deepEqual(resolveReadinessIssueTarget({ field: "lightingConfig.localLights[0].distance" }, config), { type: "local_light", id: "local-a" });
});

test("publish readiness issues route media and configuration-level concerns to the right workspace", () => {
  assert.deepEqual(resolveReadinessIssueTarget({ field: "thumbnailAssetId" }, config), { type: "media" });
  assert.deepEqual(resolveReadinessIssueTarget({ field: "gallery[1].assetId" }, config), { type: "media" });
  assert.deepEqual(resolveReadinessIssueTarget({ field: "roomConfig.navigation" }, config), { type: "waypoints" });
  assert.deepEqual(resolveReadinessIssueTarget({ field: "environmentConfig.id" }, config), { type: "showroom" });
});
