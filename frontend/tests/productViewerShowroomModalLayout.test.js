import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const viewer = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");
const viewerCss = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const modalCss = readFileSync(new URL("../src/showroom-v2/showroomV2.css", import.meta.url), "utf8");

function relativeLuminance([red, green, blue]) {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
}

function contrastRatio(foreground, background) {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

test("showroom modal exposes a mode-specific product viewer layout hook", () => {
  assert.match(viewer, /mode === "showroom-modal"/);
  assert.match(viewer, /public-product-viewer--showroom-modal/);
});

test("wide showroom modals use one connected controls, canvas, and info workspace", () => {
  assert.match(viewerCss, /--pv-controls-width:\s*13rem/);
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal \.pv-canvas[\s\S]*inset:\s*0 var\(--pv-info-width\) 0 var\(--pv-controls-width\)/);
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal \.pv-left-panel[\s\S]*bottom:\s*0[\s\S]*width:\s*var\(--pv-controls-width\)/);
  assert.doesNotMatch(viewerCss, /left:\s*calc\(-1 \* \(var\(--pv-external-controls-width\)/);
  assert.doesNotMatch(modalCss, /\.v2-modal-overlay:has\(\.public-product-viewer--showroom-modal\)[\s\S]{0,180}transform:\s*translateX/);
});

test("collapsing the showroom controls expands the canvas without shifting the modal", () => {
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal:has\(\.pv-left-panel--collapsed\)[\s\S]*--pv-controls-width:\s*2\.75rem/);
  assert.match(modalCss, /\.v2-modal-overlay:has\(\.public-product-viewer--showroom-modal\)[\s\S]*width:\s*min\(90vw, 100rem\)/);
});

test("the full-height controls rail keeps its content tracks compact", () => {
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal \.pv-left-panel[\s\S]*align-content:\s*start/);
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal \.pv-left-panel[\s\S]*grid-auto-rows:\s*max-content/);
});

test("showroom modal colors use an accessible semantic dark palette", () => {
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal\s*{[\s\S]*--pv-surface-panel:\s*#111827/);
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal\s*{[\s\S]*--pv-text-muted:\s*rgba\(226, 232, 240, 0\.52\)/);
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal\s*{[\s\S]*--pv-accent:\s*#38bdf8/);
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal \.pv-info-panel[\s\S]*background:\s*var\(--pv-surface-panel\)/);

  const panel = [17, 24, 39];
  const muted = [226, 232, 240].map((channel, index) => Math.round((channel * 0.52) + (panel[index] * 0.48)));
  assert.ok(contrastRatio(muted, panel) >= 4.5);
});

test("selected product controls expose state without relying on color alone", () => {
  assert.match(viewer, /aria-pressed={viewMode === mode\.value}/);
  assert.match(viewer, /aria-pressed={activeColorId === color\.id}/);
  assert.match(viewer, /aria-pressed={activeMaterialId === material\.id}/);
  assert.match(viewerCss, /\.pv-segmented button\.is-active,[\s\S]*box-shadow:\s*inset 0 -2px 0 var\(--pv-accent\)/);
});

test("showroom gallery uses a dark matte and preserves the full product image", () => {
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal \.pv-gallery-frame\s*{[\s\S]*background:\s*var\(--pv-surface-raised\)/);
  assert.match(viewerCss, /\.public-product-viewer--showroom-modal \.pv-gallery-frame img\s*{[\s\S]*object-fit:\s*contain/);
});

test("touch-capable viewers provide 44px control targets", () => {
  assert.match(viewerCss, /@media \(pointer:\s*coarse\)[\s\S]*\.pv-toolbar button[\s\S]*min-width:\s*44px[\s\S]*min-height:\s*44px/);
});
