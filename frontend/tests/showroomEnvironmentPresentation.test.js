import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sceneSource = readFileSync(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");
const inspectorSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomInspector.jsx", import.meta.url), "utf8");

test("public showroom suppresses missing placement placeholders instead of exposing technical titles", () => {
  assert.match(sceneSource, /if \(!hidden && !url && mode !== "editor"\) return null;/);
});

test("HDR background remains visible unless an operator explicitly disables it", () => {
  assert.match(sceneSource, /environmentConfig\?\.showBackground !== false/);
  assert.match(inspectorSource, /showBackground: nextEnvironment \? \(isChangingEnvironment \? true : environmentConfig\.showBackground !== false\) : false/);
});

test("showroom environment inspector provides a visual HDR preview and state", () => {
  assert.match(inspectorSource, /selectedEnvironment\?\.hdrAsset\?\.previewImage\?\.publicUrl/);
  assert.match(inspectorSource, /showroomInspector\.environmentPreviewReady/);
  assert.match(inspectorSource, /showroomInspector\.environmentPreviewUnavailable/);
});
