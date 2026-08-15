import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  createWaypointPreviewPose,
  rotateWaypointPreviewPose,
} from "../src/admin/showroom-editor/waypointPreview.js";

describe("waypoint preview pose", () => {
  it("keeps the visitor camera at the waypoint eye position", () => {
    const pose = createWaypointPreviewPose({ position: [4, 0.2, -3], facingYaw: 45, facingPitch: 10 }, 1.7);
    assert.deepEqual(pose.position, [4, 1.9, -3]);
    assert.equal(pose.yaw, 45);
    assert.equal(pose.pitch, 10);
  });

  it("changes only the look direction while previewing", () => {
    const pose = createWaypointPreviewPose({ position: [4, 0, -3], facingYaw: 0 }, 1.7);
    const rotated = rotateWaypointPreviewPose(pose, 100, -50);
    assert.deepEqual(rotated.position, [4, 1.7, -3]);
    assert.equal(rotated.yaw, 20);
    assert.equal(rotated.pitch, 10);
  });

  it("centers the preview controls and hides the competing canvas coach mark", () => {
    const editorSource = readFileSync(new URL("../src/admin/ShowroomEditorPage.jsx", import.meta.url), "utf8");
    const css = readFileSync(new URL("../src/showroom-v2/showroomV2.css", import.meta.url), "utf8");
    assert.match(editorSource, /!coachDismissed && !waypointPreviewId/);
    assert.match(css, /\.v2-waypoint-preview-controls\s*\{[\s\S]*?left: 50%;[\s\S]*?transform: translateX\(-50%\);/);
  });

  it("stops preview without resetting the camera when the editing context changes", () => {
    const editorSource = readFileSync(new URL("../src/admin/ShowroomEditorPage.jsx", import.meta.url), "utf8");
    assert.match(editorSource, /const cancelWaypointPreview = useCallback\(\(restoreCamera = true\)/);
    assert.match(editorSource, /if \(restoreCamera && restore && orbitRef\.current\)/);
    assert.match(editorSource, /waypointId !== waypointPreviewId\) cancelWaypointPreviewRef\.current\(false\)/);
    assert.match(editorSource, /tab !== "waypoints" && waypointPreviewId\) cancelWaypointPreview\(false\)/);
    assert.match(editorSource, /setLeftPanelTab=\{handleLeftPanelTabChange\}/);
  });

  it("removes the persistent drag-to-orbit hint while retaining the empty-canvas state", () => {
    const overlaysSource = readFileSync(new URL("../src/admin/showroom-editor/CanvasToolbarOverlays.jsx", import.meta.url), "utf8");
    assert.match(overlaysSource, /if \(empty\)/);
    assert.doesNotMatch(overlaysSource, /className="v2-canvas-hint"/);
  });
});
