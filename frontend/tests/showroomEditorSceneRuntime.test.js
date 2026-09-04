import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const runtimeSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorSceneRuntime.jsx", import.meta.url), "utf8");
const viewportSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorViewport.jsx", import.meta.url), "utf8");

test("Showroom scene/readiness composition is isolated from the editor shell", () => {
  assert.match(runtimeSource, /<CanvasPerformanceBridge/);
  assert.match(runtimeSource, /<ScenePreparationCoordinator/);
  assert.match(runtimeSource, /<SceneWarmupBridge/);
  assert.match(runtimeSource, /<ShowroomV2Scene/);
  assert.match(runtimeSource, /<ShowroomPostProcessing/);
  assert.match(viewportSource, /<ShowroomEditorSceneRuntime/);
});
