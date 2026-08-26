import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("window exterior is rendered in the shared editor and public showroom scene", async () => {
  const source = await readFile(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");
  assert.match(source, /<WindowExterior\s+config=\{exteriorConfig\}\s+lightingConfig=\{lighting\}\s+animate=\{mode !== "editor"\}\s+\/>/);
  assert.match(source, /&& !exteriorConfig\.enabled/);
});

test("window exterior uses the linked directional source only when a showroom opts in", async () => {
  const source = await readFile(new URL("../src/showroom-v2/WindowExterior.jsx", import.meta.url), "utf8");
  assert.match(source, /resolveExteriorSunPosition\(lightingConfig, visuals\.sun\)/);
  assert.match(source, /<Sky[^>]*sunPosition=\{sunPosition\}/);
});

test("window exterior replaces the opaque studio backdrop so it stays visible in editor and viewer", async () => {
  const source = await readFile(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");
  assert.match(source, /hideBackdrop=\{showHdrBackground \|\| exteriorConfig\.enabled\}/);
});

test("window exterior lighting panel exposes preset, time and dynamic-motion controls", async () => {
  const source = await readFile(new URL("../src/admin/showroom-editor/LightingPanel.jsx", import.meta.url), "utf8");
  assert.match(source, /showroomInspector\.windowExterior/);
  assert.match(source, /EXTERIOR_TIMES_OF_DAY/);
  assert.match(source, /EXTERIOR_MOTION_MODES/);
});
