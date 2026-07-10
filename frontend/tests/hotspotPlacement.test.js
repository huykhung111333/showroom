import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Placement-mode affordance lives in ProductEditorCanvas (a React/R3F component
// with no DOM renderer under node --test), so we assert on its source plus the
// CSS and i18n it depends on.
const canvasSource = readFileSync(new URL("../src/admin/editor/ProductEditorCanvas.jsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/editor.json", import.meta.url), "utf8"));
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/editor.json", import.meta.url), "utf8"));

describe("hotspot placement affordance", () => {
  it("signals placement mode on the canvas stage and shows a hint", () => {
    assert.ok(canvasSource.includes("hotspotPlacementMode"), "reads the placement mode");
    assert.ok(canvasSource.includes("is-placing"), "toggles an is-placing class on the stage");
    assert.ok(canvasSource.includes("pe-canvas-placement-hint"), "renders an overlay hint while placing");
  });

  it("cancels placement with the Escape key", () => {
    assert.ok(/Escape/.test(canvasSource), "listens for Escape");
    assert.ok(/setHotspotPlacementMode\(\s*["']idle["']\s*\)/.test(canvasSource), "Esc resets placement to idle");
  });

  it("styles the placement cursor as a crosshair", () => {
    assert.ok(/\.pe-canvas-stage\.is-placing[^{]*\{[^}]*cursor:\s*crosshair/s.test(css), "crosshair cursor while placing");
  });

  it("has the escToCancel label in both locales", () => {
    assert.equal(typeof en.hotspotPanel?.escToCancel, "string");
    assert.equal(typeof vi.hotspotPanel?.escToCancel, "string");
  });
});
