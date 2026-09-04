import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DEFAULT_NAVIGATION_CONFIG } from "../src/showroom-v2/waypointNavigation.js";

// The Guided Waypoints "Marker display" controls must write the exact navigation
// fields the viewer reads (WaypointMarker.jsx / computeMarkerOpacity /
// shouldHideForOcclusion). A previous bug wrote dead keys the viewer ignored.
const panelSource = readFileSync(
  new URL("../src/admin/showroom-editor/WaypointsPanel.jsx", import.meta.url),
  "utf8",
);
const viewerMarkerSource = readFileSync(
  new URL("../src/showroom-v2/viewer/WaypointMarker.jsx", import.meta.url),
  "utf8",
);
// EditorWaypointMarker moved out of ShowroomEditorPage.jsx into its own
// module as part of X3's inspector-composition extraction (Phase 6) —
// still the same component, just relocated.
const editorSource = readFileSync(
  new URL("../src/admin/showroom-editor/CanvasBridges.jsx", import.meta.url),
  "utf8",
);

describe("waypoint marker display controls field mapping", () => {
  it("writes only canonical navigation fields", () => {
    assert.ok(panelSource.includes("markerLabelsEnabled"), "must toggle markerLabelsEnabled");
    assert.ok(panelSource.includes("markerDistanceFadeEnabled"), "must toggle markerDistanceFadeEnabled");
    assert.ok(panelSource.includes("hide_when_occluded"), "occlusion option must use hide_when_occluded");
    assert.ok(panelSource.includes("markerShape"), "must set markerShape");
    assert.ok(panelSource.includes("markerColor"), "must set markerColor");
    assert.ok(panelSource.includes("markerScale"), "must set markerScale");
    assert.ok(panelSource.includes("markerOpacity"), "must set markerOpacity");
    assert.ok(panelSource.includes("markerGlowIntensity"), "must set markerGlowIntensity");
    assert.ok(panelSource.includes("markerPulseIntensity"), "must set markerPulseIntensity");
    assert.ok(panelSource.includes("markerLightIntensity"), "must set markerLightIntensity");
  });

  it("does not reference the dead field names or option values", () => {
    assert.ok(!panelSource.includes("showMarkerLabels"), "dead field showMarkerLabels must be gone");
    assert.ok(!panelSource.includes("hide_when_blocked"), "dead option hide_when_blocked must be gone");
  });

  it("canonical fields exist in the navigation defaults the viewer consumes", () => {
    assert.equal(typeof DEFAULT_NAVIGATION_CONFIG.markerLabelsEnabled, "boolean");
    assert.equal(typeof DEFAULT_NAVIGATION_CONFIG.markerDistanceFadeEnabled, "boolean");
    assert.equal(typeof DEFAULT_NAVIGATION_CONFIG.markerDistanceFadeRadius, "number");
    // A "click to walk here" marker that stays visible/clickable-looking while
    // hidden behind scenery is misleading, so this defaults to hiding rather
    // than always_visible (admins can still flip it back per-showroom).
    assert.equal(DEFAULT_NAVIGATION_CONFIG.markerOcclusionBehavior, "hide_when_occluded");
  });

  it("marker color/shape/light appearance fields are actually consumed by the viewer", () => {
    for (const field of ["markerColor", "markerShape", "markerScale", "markerOpacity", "markerGlowIntensity", "markerPulseIntensity", "markerLightIntensity"]) {
      assert.ok(viewerMarkerSource.includes(field), `viewer WaypointMarker must read ${field}`);
    }
  });

  it("applies the marker-shape glow policy before rendering the additive sprite", () => {
    assert.ok(viewerMarkerSource.includes("shouldRenderMarkerGlow(config)"));
    assert.ok(viewerMarkerSource.includes("{renderGlow && glowIntensity > 0 && ("));
  });

  it("editor marker previews the visitor-facing shape, color, scale, and opacity", () => {
    for (const field of ["markerColor", "markerShape", "markerScale", "markerOpacity"]) {
      assert.ok(editorSource.includes(field), `editor EditorWaypointMarker must read ${field}`);
    }
  });
});
