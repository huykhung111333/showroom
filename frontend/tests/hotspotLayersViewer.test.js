import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const sceneSource = readFileSync(new URL("../src/viewer/ProductViewerScene.jsx", import.meta.url), "utf8");
const experienceSource = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");
const runtimeSource = readFileSync(new URL("../src/viewer/viewerRuntimeConfig.js", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/viewer.json", import.meta.url), "utf8"));
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/viewer.json", import.meta.url), "utf8"));

describe("ProductViewerScene hotspot layer filtering (T3.3)", () => {
  it("filters hotspots by hiddenLayers before rendering them", () => {
    assert.ok(sceneSource.includes("filterHotspotsByHiddenLayers"), "must use the pure layer filter");
    assert.ok(sceneSource.includes("hiddenLayers"), "must accept a hiddenLayers prop");
  });
});

describe("ProductViewerExperience layer toggle UI (T3.3)", () => {
  it("initializes hiddenLayers in viewer state", () => {
    assert.ok(runtimeSource.includes("hiddenLayers: []"), "createViewerInitialState must default hiddenLayers to []");
  });

  it("threads hiddenLayers into the scene and renders a toggle per layer", () => {
    assert.ok(experienceSource.includes("hiddenLayers={viewerState.hiddenLayers}"), "must pass hiddenLayers to ProductViewerScene");
    assert.ok(experienceSource.includes("listHotspotLayers(product.hotspots)"), "must derive the layer list from the served product");
    assert.ok(experienceSource.includes("toggleLayer"), "must expose a toggle handler");
    assert.ok(experienceSource.includes("controls.layersHeading"), "renders a Layers section heading");
  });

  it("defines the layers heading in both locales", () => {
    assert.equal(typeof en.controls.layersHeading, "string");
    assert.equal(typeof vi.controls.layersHeading, "string");
  });
});
