import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const viewerSource = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");
const quickViewStyles = readFileSync(new URL("../src/viewer/productQuickView.css", import.meta.url), "utf8");

test("quick-view customization keeps a labelled header and a single scrolling control surface", () => {
  assert.match(viewerSource, /pv-quick-view-customization__drawer-header/);
  assert.match(viewerSource, /pv-quick-view-customization__drawer-title/);
  assert.match(quickViewStyles, /pv-quick-view-customization__drawer\s*\{[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\)/);
  assert.match(quickViewStyles, /pv-quick-view-customization__drawer\s*\{[^}]*overflow:\s*hidden/);
  assert.match(quickViewStyles, /pv-quick-view-customization__drawer\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(quickViewStyles, /pv-quick-view-customization \.pv-left-panel--quick-rail\s*\{[^}]*overflow-y:\s*auto/);
});

test("quick-view mode choices stay on one compact row at desktop widths", () => {
  assert.match(quickViewStyles, /pv-control-group--view-mode \.pv-segmented\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/);
});

test("quick-view control groups retain their content height when a product has few settings", () => {
  assert.match(quickViewStyles, /pv-quick-view-customization \.pv-left-panel--quick-rail\s*\{[^}]*align-content:\s*start/);
  assert.match(quickViewStyles, /pv-quick-view-customization \.pv-left-panel--quick-rail\s*\{[^}]*grid-auto-rows:\s*max-content/);
});
