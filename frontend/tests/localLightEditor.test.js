import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workspacePanelSource = readFileSync(
  new URL("../src/admin/showroom-editor/ShowroomEditorWorkspacePanels.jsx", import.meta.url),
  "utf8",
);
const lightingControllerSource = readFileSync(
  new URL("../src/admin/showroom-editor/useShowroomLightingController.js", import.meta.url),
  "utf8",
);
const sceneWorkspaceStateSource = readFileSync(
  new URL("../src/admin/showroom-editor/useShowroomSceneWorkspaceState.js", import.meta.url),
  "utf8",
);
const sceneRuntimeSource = readFileSync(
  new URL("../src/admin/showroom-editor/ShowroomEditorSceneRuntime.jsx", import.meta.url),
  "utf8",
);
const panelSource = readFileSync(
  new URL("../src/admin/showroom-editor/LightingPanel.jsx", import.meta.url),
  "utf8",
);
const inspectorSource = readFileSync(
  new URL("../src/admin/showroom-editor/LightInspector.jsx", import.meta.url),
  "utf8",
);
const vi = JSON.parse(readFileSync(
  new URL("../src/i18n/locales/vi/showroomEditor.json", import.meta.url),
  "utf8",
));
const en = JSON.parse(readFileSync(
  new URL("../src/i18n/locales/en/showroomEditor.json", import.meta.url),
  "utf8",
));

test("editor owns local point lights outside the ceiling-light collection", () => {
  assert.match(sceneWorkspaceStateSource, /normalizeLocalLights\(config\.lightingConfig\?\.localLights\)/);
  assert.match(workspacePanelSource, /localLights=\{s\.localLights\}/);
  assert.match(lightingControllerSource, /handleUpdateSelectedLight/);
  assert.match(sceneWorkspaceStateSource, /selectedLightKind === "local"/);
  assert.match(sceneRuntimeSource, /handleSelectLight\(lightId,\s*lightKind\)/);
  assert.match(lightingControllerSource, /handleSelectLight\(nextLight\.id,\s*"local"\)/);
  assert.match(panelSource, /localLights\.map\(\(light\)/);
  assert.match(panelSource, /onAddLocalLight/);
});

test("point-light inspector exposes falloff controls without ceiling-only actions", () => {
  assert.match(inspectorSource, /LOCAL_LIGHT_TYPES\.POINT/);
  assert.match(inspectorSource, /isPointLight\s*\?/);
  assert.match(inspectorSource, /!isPointLight\s*&&[\s\S]*onAttachToCeiling/);
  assert.match(inspectorSource, /lightInspector\.pointLightNoShadows/);
});

test("light color and Kelvin presets read as one color control", () => {
  assert.match(inspectorSource, /v2-light-color-control/);
  assert.match(inspectorSource, /lightInspector\.colorValue/);
  assert.match(panelSource, /lighting\.colorTemperaturePresets/);
  assert.match(panelSource, /lighting\.colorTemperatureHint/);
  assert.match(panelSource, /aria-pressed=\{isSelected\}/);
  assert.match(panelSource, /v2-kelvin-chip-swatch/);

  for (const key of [
    "colorTemperaturePresets",
    "colorTemperatureHint",
    "customColor",
  ]) {
    assert.equal(typeof vi.lighting[key], "string", `missing vi lighting.${key}`);
    assert.ok(vi.lighting[key].trim());
    assert.equal(typeof en.lighting[key], "string", `missing en lighting.${key}`);
    assert.ok(en.lighting[key].trim());
  }

  assert.equal(typeof vi.lightInspector.colorValue, "string");
  assert.equal(typeof en.lightInspector.colorValue, "string");
});
