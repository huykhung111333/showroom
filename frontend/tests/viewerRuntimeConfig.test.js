import assert from "node:assert/strict";
import test from "node:test";
import {
  buildViewerRuntimeConfig,
  createViewerInitialState,
} from "../src/viewer/viewerRuntimeConfig.js";
import { resolveHotspotAction } from "../src/viewer/viewerConfig.js";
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

test("resolveHotspotAction prefers action object and falls back to info", () => {
  assert.deepEqual(resolveHotspotAction({ action: { type: "toggle_variant", variantColorId: "red" } }), {
    type: "toggle_variant",
    variantColorId: "red",
  });
  assert.deepEqual(resolveHotspotAction({ title: "Legacy" }), { type: "info" });
});
