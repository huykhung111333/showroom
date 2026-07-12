import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validateHotspotAction,
  validateHotspotFocus,
  validateHotspotMarker,
  validateHotspotMedia,
} from "../src/lib/productDraftService.js";

const NO_REFS = { colorIds: new Set(), materialIds: new Set(), tourStepIds: new Set() };

function collect(hotspot, refs = NO_REFS) {
  const errors = [];
  validateHotspotMarker(hotspot, errors);
  validateHotspotFocus(hotspot, errors);
  validateHotspotMedia(hotspot, errors);
  validateHotspotAction(hotspot, errors, refs);
  return errors;
}

test("a fully-populated schema-v2 hotspot passes validation", () => {
  const hotspot = {
    localId: "hs-1",
    title: "A",
    marker: {
      position: [1, 2, 3],
      normal: [0, 1, 0],
      anchorMode: "surface",
      style: {
        shape: "icon",
        icon: "info",
        color: "#ff0000",
        size: "l",
        idleAnimation: "pulse",
        labelText: "x",
        alwaysShowLabel: true,
      },
    },
    focus: {
      enabled: true,
      cameraPosition: [0, 1, 3],
      target: [1, 2, 3],
      transitionPreset: "dolly_in",
      easingId: "back",
      durationMs: 1200,
    },
    action: {
      type: "show_panel",
      media: { type: "image", assetKey: "products/hero.png", alt: "hero" },
      richBody: "**hi**",
    },
    layerId: "layer-1",
    visibilityRule: { mode: "variant", variantColorId: null, variantMaterialId: null, tourStepId: null, maxDistance: 0 },
  };

  assert.deepEqual(collect(hotspot), []);
});

test("unknown enum values on new fields do not block save", () => {
  const hotspot = {
    marker: { position: [0, 0, 0], style: { shape: "bogus", size: "xl", idleAnimation: "wiggle" } },
    focus: { easingId: "boing" },
    action: { type: "show_panel", media: { type: "hologram", assetKey: "products/x.png" } },
    visibilityRule: { mode: "telepathy" },
    layerId: "anything",
  };

  assert.deepEqual(collect(hotspot), []);
});

test("media.assetKey that is an absolute URL is rejected", () => {
  const hotspot = {
    marker: { position: [0, 0, 0] },
    action: { type: "show_panel", media: { type: "image", assetKey: "https://evil.example/x.png" } },
  };
  const errors = collect(hotspot);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, "HOTSPOT_INVALID_MEDIA");
});

test("media.assetKey with traversal or absolute path is rejected", () => {
  assert.ok(collect({ action: { media: { assetKey: "../secrets.png" } } }).some((e) => e.code === "HOTSPOT_INVALID_MEDIA"));
  assert.ok(collect({ action: { media: { assetKey: "/abs/path.png" } } }).some((e) => e.code === "HOTSPOT_INVALID_MEDIA"));
});

test("empty or absent media does not error", () => {
  assert.deepEqual(collect({ action: { type: "show_panel", media: { type: "none", assetKey: "" } } }), []);
  assert.deepEqual(collect({ action: { type: "show_panel" } }), []);
});
