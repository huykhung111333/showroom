import assert from "node:assert/strict";
import test from "node:test";
import { normalizeHotspot } from "../src/canvas/hotspotSchema.js";

const DEFAULT_STYLE = {
  shape: "dot",
  icon: null,
  color: null,
  size: "m",
  idleAnimation: "pulse",
  labelText: null,
  alwaysShowLabel: false,
};

test("normalizeHotspot fills exact defaults for an empty hotspot", () => {
  const result = normalizeHotspot({});
  assert.equal(result.title, "");
  assert.equal(result.description, "");
  assert.deepEqual(result.marker.position, [0, 0, 0]);
  assert.deepEqual(result.marker.normal, [0, 1, 0]);
  assert.equal(result.marker.anchorMode, "surface");
  assert.deepEqual(result.marker.style, DEFAULT_STYLE);
  assert.equal(result.focus.enabled, true);
  assert.equal(result.focus.transitionPreset, "smooth_orbit");
  assert.equal(result.focus.easingId, "smooth");
  assert.equal(result.focus.durationMs, 1200);
  assert.equal(result.action.type, "show_panel");
  assert.deepEqual(result.action.media, { type: "none", assetKey: "", alt: "" });
  assert.equal(result.action.richBody, null);
  assert.equal(result.layerId, null);
  assert.deepEqual(result.visibilityRule, {
    mode: "always",
    variantColorId: null,
    variantMaterialId: null,
    tourStepId: null,
    maxDistance: 0,
  });
});

test("normalizeHotspot upgrades legacy top-level fields to schema v2", () => {
  const legacy = {
    id: "hs-legacy",
    title: "Legacy",
    description: "old",
    markerPosition: [1, 2, 3],
    cameraPosition: [4, 5, 6],
    target: [7, 8, 9],
    actionType: "show_text", // legacy alias for show_panel
    iconType: "plus",
    url: "https://example.com",
    visibilityRule: "always", // legacy string form
  };
  const result = normalizeHotspot(legacy);

  assert.equal(result.id, "hs-legacy");
  assert.deepEqual(result.marker.position, [1, 2, 3]);
  assert.deepEqual(result.focus.cameraPosition, [4, 5, 6]);
  assert.deepEqual(result.focus.target, [7, 8, 9]);
  assert.equal(result.action.type, "show_panel"); // show_text folded in
  assert.equal(result.marker.style.shape, "icon"); // iconType implies icon shape
  assert.equal(result.marker.style.icon, "plus");
  assert.equal(result.visibilityRule.mode, "always");
});

test("normalizeHotspot preserves an existing nested marker.anchor", () => {
  const anchor = {
    type: "mesh_surface",
    objectName: "Body",
    localPosition: [0.1, 0.2, 0.3],
    localNormal: [0, 1, 0],
    worldPosition: [1, 1, 1],
    worldNormal: [0, 1, 0],
  };
  const result = normalizeHotspot({ marker: { position: [1, 1, 1], anchor } });
  assert.deepEqual(result.marker.anchor, anchor);
});

test("normalizeHotspot coerces invalid enum values to defaults", () => {
  const result = normalizeHotspot({
    marker: { style: { shape: "bogus", size: "xl", idleAnimation: "wiggle" } },
    focus: { transitionPreset: "warp", easingId: "boing", durationMs: 999999 },
    action: { type: "explode", media: { type: "hologram" } },
    visibilityRule: { mode: "telepathy", maxDistance: -5 },
  });
  assert.equal(result.marker.style.shape, "dot");
  assert.equal(result.marker.style.size, "m");
  assert.equal(result.marker.style.idleAnimation, "pulse");
  assert.equal(result.focus.transitionPreset, "smooth_orbit");
  assert.equal(result.focus.easingId, "smooth");
  assert.equal(result.focus.durationMs, 1200); // out-of-range clamps to default
  assert.equal(result.action.type, "show_panel");
  assert.equal(result.action.media.type, "none");
  assert.equal(result.visibilityRule.mode, "always");
  assert.equal(result.visibilityRule.maxDistance, 0); // negative rejected
});

test("normalizeHotspot is idempotent", () => {
  const once = normalizeHotspot({
    id: "hs-1",
    title: "T",
    markerPosition: [1, 2, 3],
    actionType: "open_url",
    url: "https://example.com",
    marker: { style: { shape: "icon", icon: "price", color: "#ff0000", size: "l" } },
    focus: { transitionPreset: "dolly_in", easingId: "back", durationMs: 800 },
  });
  const twice = normalizeHotspot(once);
  assert.deepEqual(twice, once);
});

test("normalizeHotspot does not mutate its input", () => {
  const input = { marker: { position: [1, 2, 3] }, focus: {}, action: {} };
  const snapshot = JSON.parse(JSON.stringify(input));
  normalizeHotspot(input);
  assert.deepEqual(input, snapshot);
});

test("normalizeHotspot defaults focus.customized to false", () => {
  const result = normalizeHotspot({});
  assert.equal(result.focus.customized, false);
});

test("normalizeHotspot preserves focus.customized when true", () => {
  const result = normalizeHotspot({ focus: { customized: true, cameraPosition: [1, 1, 1], target: [0, 0, 0] } });
  assert.equal(result.focus.customized, true);
});
