import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const fieldsSource = readFileSync(new URL("../src/admin/showroom-editor/InspectorFields.jsx", import.meta.url), "utf8");
const showroomInspectorSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomInspector.jsx", import.meta.url), "utf8");
const lightingPanelSource = readFileSync(new URL("../src/admin/showroom-editor/LightingPanel.jsx", import.meta.url), "utf8");
const waypointsPanelSource = readFileSync(new URL("../src/admin/showroom-editor/WaypointsPanel.jsx", import.meta.url), "utf8");
const scenePanelSource = readFileSync(new URL("../src/admin/showroom-editor/ScenePanel.jsx", import.meta.url), "utf8");
const waypointSource = readFileSync(new URL("../src/admin/showroom-editor/WaypointInspector.jsx", import.meta.url), "utf8");
const mediaSource = readFileSync(new URL("../src/admin/showroom-editor/MediaGalleryInspector.jsx", import.meta.url), "utf8");
const workspacePanelsSource = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorWorkspacePanels.jsx", import.meta.url), "utf8");
const panelChromeSource = readFileSync(new URL("../src/admin/showroom-editor/EditorPanelChrome.jsx", import.meta.url), "utf8");
const cssSource = readFileSync(new URL("../src/showroom-v2/showroomV2.css", import.meta.url), "utf8");

describe("Showroom editor inspector presentation", () => {
  it("keeps accordion relationships valid while a section is collapsed", () => {
    assert.ok(fieldsSource.includes("aria-controls={open ? contentId : undefined}"));
  });

  it("keeps waypoint connection controls as separate, named actions", () => {
    assert.ok(!waypointSource.includes('<label key={other.id} className="v2-toggle v2-waypoint-connection-row">'));
    assert.ok(waypointSource.includes("aria-pressed={twoWay}"));
    assert.ok(waypointSource.includes('"waypointInspector.connectionDirection"'));
  });

  it("uses the shared modal primitive for gallery-item editing", () => {
    assert.ok(mediaSource.includes('import { Modal } from "../AdminCommon"'));
    assert.ok(mediaSource.includes('<Modal'));
    assert.ok(mediaSource.includes('variant="bare"'));
  });

  it("removes the inert resize handle from the tab order while the right inspector is collapsed", () => {
    assert.ok(workspacePanelsSource.includes('disabled={s.editorLayout.rightCollapsed}'));
  });

  it("exposes the subtle collapsed-panel activity state to assistive technology", () => {
    assert.ok(panelChromeSource.includes('t("shell.panelHasUpdates")'));
  });

  it("changes inspector form density instead of squeezing two columns at narrow widths", () => {
    assert.ok(cssSource.includes("@container v2-inspector"));
    assert.ok(cssSource.includes("grid-template-columns: minmax(0, 1fr);"));
  });

  it("keeps presentation and visitor controls in their respective workspaces", () => {
    assert.ok(lightingPanelSource.includes("<FloorStyleControls roomConfig={roomConfig} onRoom={onRoom} />"));
    assert.ok(scenePanelSource.includes("roomConfig={roomConfig}\n          onRoom={onRoom}\n          selectedLightId={selectedLightId}"));
    assert.ok(lightingPanelSource.includes("<WindowExteriorControls exteriorConfig={exteriorConfig} onExterior={onExterior} />"));
    assert.ok(waypointsPanelSource.includes('name="visitor-area-shape"'));
    assert.ok(!showroomInspectorSource.includes('name="show-floor"'));
    assert.ok(!showroomInspectorSource.includes('name="window-exterior-enabled"'));
    assert.ok(!showroomInspectorSource.includes('name="visitor-area-shape"'));
  });

  it("keeps advanced light vectors in one stable column in a narrow panel", () => {
    assert.ok(cssSource.includes(".v2-lighting-advanced-group.is-vector {\n  grid-template-columns: minmax(0, 1fr);"));
  });

  it("does not squeeze the single visitor-radius control into a three-column grid", () => {
    assert.ok(waypointsPanelSource.includes("v2-navigation-field-grid v2-navigation-field-grid--single"));
    assert.ok(cssSource.includes(".v2-navigation-field-grid--single {\n  grid-template-columns: minmax(0, 1fr);"));
  });
});
