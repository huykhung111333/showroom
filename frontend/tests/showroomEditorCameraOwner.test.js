import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const ownerSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorCameraOwner.jsx", import.meta.url), "utf8");
const viewportSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorViewport.jsx", import.meta.url), "utf8");

test("Showroom camera controls have one canvas composition owner", () => {
  assert.match(ownerSource, /<OrbitControls/);
  assert.match(ownerSource, /<EditorCameraController/);
  assert.match(ownerSource, /<WaypointPreviewCameraController/);
  assert.match(ownerSource, /disabled=\{transformDragging \|\| Boolean\(waypointPreviewId\)\}/);
  assert.match(viewportSource, /<ShowroomEditorCameraOwner/);
});
