import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url),
  "utf8",
);

test("showroom clone and instancing paths receive the same transparent-shadow policy", () => {
  assert.match(source, /enableModelShadows\(next,\s*\{\s*transparentShadowMode\s*\}\)/);
  assert.match(source, /createInstancePlan\(scene,\s*\{\s*transparentShadowMode\s*\}\)/);
  assert.match(source, /resolveMeshShadowFlags\(child\.material,\s*\{\s*transparentShadowMode\s*\}\)/);
  assert.match(source, /transparentShadowMode=\{lightingRuntime\.transparentShadowMode\}/);
});

test("directional daylight uses an in-scene target and bounded VSM shadow controls", () => {
  assert.match(source, /<primitive\s+object=\{targetObject\}\s+position=\{lighting\.target\}/);
  assert.match(source, /target=\{targetObject\}/);
  assert.match(source, /shadow-intensity=\{lighting\.shadowIntensity\}/);
  assert.match(source, /shadow-blurSamples=\{lighting\.shadowBlurSamples\}/);
});

test("local point lights render with a bounded viewer budget and never request shadows", () => {
  assert.match(source, /selectRenderableLocalLights\(lights\)/);
  assert.match(source, /<pointLight[\s\S]*castShadow=\{false\}/);
  assert.match(source, /lights=\{lighting\.localLights\}/);
});

test("editor light helpers use the light label instead of a hard-coded English marker", () => {
  assert.match(source, /className=\{`v2-light-marker[^`]*`\}>\s*\{light\.label\}/);
});

test("scene caches measured GLTF bounds so viewer and editor share shadow fitting", () => {
  assert.match(source, /measuredBoundsByPlacementId/);
  assert.match(source, /boundsByPlacementId:\s*effectiveBoundsByPlacementId/);
  assert.match(source, /onBounds=\{handlePlacementBounds\}/);
});
