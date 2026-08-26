import assert from "node:assert/strict";
import test from "node:test";
import {
  buildViewerRuntimeConfig,
  createViewerInitialState,
} from "../src/viewer/viewerRuntimeConfig.js";
import {
  resolveHotspotAction,
  resolveZoomLimits,
  resolveZoomOutMode,
} from "../src/viewer/viewerConfig.js";
import { validateProductConfigResponse } from "../src/api/responseValidation.js";

test("buildViewerRuntimeConfig preserves admin-only viewer settings", () => {
  const source = {
    id: "product-1",
    name: "Configured Product",
    modelUrl: "https://assets.example/model.glb",
    viewMode: "showcase",
    cameraConfig: { fov: 36, position: [1, 2, 3], target: [0, 0.5, 0] },
    introConfig: { enabled: true, autoPlay: true, presetId: "dolly_in" },
    floorConfig: { visible: false, color: "#111111" },
    lightingConfig: { ambientIntensity: 1.4, dirIntensity: 0.8 },
    environmentConfig: { id: "studio", showBackground: true },
    hotspots: [{ localId: "hs-1", markerPosition: [0, 1, 0] }],
    tour: { enabled: true, steps: [{ localId: "ts-1", order: 0 }] },
    colors: [{ id: "color-1", label: "Blue", value: "#0000ff" }],
    materials: [{ id: "mat-1", label: "Matte", roughness: 1 }],
    defaultColorId: "color-1",
    defaultMaterialId: "mat-1",
  };

  const runtime = buildViewerRuntimeConfig(source);
  const initialState = createViewerInitialState(runtime);

  assert.deepEqual(runtime.cameraConfig, source.cameraConfig);
  assert.deepEqual(runtime.introConfig, source.introConfig);
  assert.deepEqual(runtime.tour, source.tour);
  assert.equal(initialState.viewMode, "showcase");
  assert.equal(initialState.activeColorId, "color-1");
  assert.equal(initialState.activeMaterialId, "mat-1");
  assert.deepEqual(initialState.cameraConfig, source.cameraConfig);
  assert.equal(runtime.lightingConfig.presentation, "studio");
  assert.equal(runtime.lightingConfig.fillIntensity, 0.24);
});

test("buildViewerRuntimeConfig deep-clones mutable config data", () => {
  const source = {
    name: "Draft",
    floorConfig: { visible: true },
    hotspots: [{ localId: "hs-1", markerPosition: [0, 1, 0] }],
  };

  const runtime = buildViewerRuntimeConfig(source, { modelUrl: "model.glb" });
  runtime.floorConfig.visible = false;
  runtime.hotspots[0].markerPosition[0] = 99;

  assert.equal(source.floorConfig.visible, true);
  assert.equal(source.hotspots[0].markerPosition[0], 0);
  assert.equal(runtime.modelUrl, "model.glb");
});

test("validateProductConfigResponse preserves serialized gallery URLs over raw snapshots", () => {
  const product = validateProductConfigResponse({
    id: "product-1",
    name: "Product",
    modelUrl: "https://assets.example/model.glb",
    publishedConfig: {
      publishedAt: "2026-01-01T00:00:00.000Z",
      configSnapshot: {
        gallery: [{ id: "hero", title: "Raw snapshot item" }],
      },
    },
    gallery: [{
      id: "hero",
      title: "Serialized item",
      url: "https://assets.example/images/hero.png",
    }],
  });

  assert.equal(product.gallery[0].url, "https://assets.example/images/hero.png");
  assert.equal(product.gallery[0].title, "Serialized item");
});

test("validateProductConfigResponse preserves hotspotNavigation from a published snapshot", () => {
  const product = validateProductConfigResponse({
    id: "product-1",
    name: "Product",
    modelUrl: "https://assets.example/model.glb",
    publishedConfig: {
      publishedAt: "2026-01-01T00:00:00.000Z",
      configSnapshot: {
        hotspotNavigation: { enabled: true, showNumbers: false },
      },
    },
  });

  assert.deepEqual(product.hotspotNavigation, { enabled: true, showNumbers: false });
});

test("validateProductConfigResponse preserves hotspot layerId and visibilityRule (T3.3/T4.2)", () => {
  const product = validateProductConfigResponse({
    id: "product-1",
    name: "Product",
    modelUrl: "https://assets.example/model.glb",
    hotspots: [
      {
        localId: "hs-layered",
        title: "Layered",
        marker: { position: [0, 1, 0] },
        layerId: "exterior",
        visibilityRule: { mode: "distance", maxDistance: 4 },
      },
      {
        localId: "hs-legacy",
        title: "Legacy string rule",
        marker: { position: [1, 1, 0] },
        visibilityRule: "always",
      },
      {
        localId: "hs-plain",
        title: "No layer or rule",
        marker: { position: [2, 1, 0] },
      },
    ],
  });

  assert.equal(product.hotspots[0].layerId, "exterior");
  assert.deepEqual(product.hotspots[0].visibilityRule, { mode: "distance", maxDistance: 4 });
  // legacy string form must survive too, not throw and not be dropped
  assert.equal(product.hotspots[1].visibilityRule, "always");
  assert.equal(product.hotspots[1].layerId, null);
  // absent fields default to null rather than being omitted
  assert.equal(product.hotspots[2].layerId, null);
  assert.equal(product.hotspots[2].visibilityRule, null);
});

test("resolveHotspotAction prefers action object and falls back to info", () => {
  assert.deepEqual(resolveHotspotAction({ action: { type: "toggle_variant", variantColorId: "red" } }), {
    type: "toggle_variant",
    variantColorId: "red",
  });
  assert.deepEqual(resolveHotspotAction({ title: "Legacy" }), { type: "info" });
});

test("legacy Showcase Daylight falls back to Studio in the visitor runtime", () => {
  const runtime = buildViewerRuntimeConfig({
    viewMode: "showcase",
    lightingConfig: { presentation: "daylight" },
  });

  assert.equal(runtime.viewMode, "showcase");
  assert.equal(runtime.lightingConfig.presentation, "studio");
});

test("resolveZoomLimits derives a conservative zoom-out cap from the normalized model frame", () => {
  const limits = resolveZoomLimits({}, { size: [2, 2, 2] });

  assert.equal(resolveZoomOutMode({}), "auto");
  assert.equal(limits.minDistance, 0.5);
  assert.equal(limits.maxDistance, 8.66);
});

test("resolveZoomLimits preserves an existing manual maxDistance for backward compatibility", () => {
  const limits = resolveZoomLimits({ minDistance: 1.5, maxDistance: 30 }, { size: [2, 2, 2] });

  assert.equal(resolveZoomOutMode({ minDistance: 1.5, maxDistance: 30 }), "manual");
  assert.deepEqual(limits, { minDistance: 1.5, maxDistance: 30 });
});

test("resolveZoomLimits keeps automatic zoom-out usable before the model frame is available", () => {
  const limits = resolveZoomLimits({ zoomOutMode: "auto" });

  assert.equal(resolveZoomOutMode({ zoomOutMode: "auto", maxDistance: 30 }), "auto");
  assert.equal(limits.maxDistance, 8);
});
