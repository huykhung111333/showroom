import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const layerSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorSelectionLayer.jsx", import.meta.url), "utf8");
const viewportSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorViewport.jsx", import.meta.url), "utf8");

test("Showroom transform, spawn, light, and waypoint gizmos share one selection layer", () => {
  assert.match(layerSource, /<TransformControls/);
  assert.match(layerSource, /<SpawnPointGizmo/);
  assert.match(layerSource, /<LightGizmoAnchor/);
  assert.match(layerSource, /<WaypointGizmoAnchor/);
  assert.match(layerSource, /<EditorWaypointConnections/);
  assert.match(viewportSource, /<ShowroomEditorSelectionLayer/);
});
