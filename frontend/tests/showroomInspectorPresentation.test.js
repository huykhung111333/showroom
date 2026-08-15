import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const fieldsSource = readFileSync(new URL("../src/admin/showroom-editor/InspectorFields.jsx", import.meta.url), "utf8");
const waypointSource = readFileSync(new URL("../src/admin/showroom-editor/WaypointInspector.jsx", import.meta.url), "utf8");
const mediaSource = readFileSync(new URL("../src/admin/showroom-editor/MediaGalleryInspector.jsx", import.meta.url), "utf8");
const pageSource = readFileSync(new URL("../src/admin/ShowroomEditorPage.jsx", import.meta.url), "utf8");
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
    assert.ok(pageSource.includes('disabled={editorLayout.rightCollapsed}'));
  });

  it("exposes the subtle collapsed-panel activity state to assistive technology", () => {
    assert.ok(pageSource.includes('t("shell.panelHasUpdates")'));
  });

  it("changes inspector form density instead of squeezing two columns at narrow widths", () => {
    assert.ok(cssSource.includes("@container v2-inspector"));
    assert.ok(cssSource.includes("grid-template-columns: minmax(0, 1fr);"));
  });
});
