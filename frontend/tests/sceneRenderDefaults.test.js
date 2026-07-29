import assert from "node:assert/strict";
import test from "node:test";
import { VSMShadowMap } from "three";
import {
  CONTACT_SHADOW_DEFAULTS,
  DEFAULT_AMBIENT_GROUND_COLOR,
  DEFAULT_AMBIENT_INTENSITY,
  DEFAULT_AMBIENT_SKY_COLOR,
  DEFAULT_DIR_INTENSITY,
  DEFAULT_FILL_LIGHT_COLOR,
  DEFAULT_FILL_LIGHT_INTENSITY,
  DEFAULT_FILL_LIGHT_POSITION,
  DEFAULT_KEY_LIGHT_COLOR,
  DEFAULT_KEY_LIGHT_POSITION,
  DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
  RENDERER_EXPOSURE,
  SHADOW_MAP_TYPE,
  SHOWROOM_VIEWER_FOV,
} from "../src/canvas/sceneRenderDefaults.js";

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

test("shared render defaults use a non-deprecated soft shadow type and a sane exposure", () => {
  // PCFSoftShadowMap is deprecated in this three.js version and silently
  // downgrades to hard PCFShadowMap at runtime, so it must not be used here.
  assert.equal(SHADOW_MAP_TYPE, VSMShadowMap);
  assert.ok(RENDERER_EXPOSURE > 0 && RENDERER_EXPOSURE <= 1.5);
});

test("showroom viewer FOV stays within a human eye-level range", () => {
  assert.ok(SHOWROOM_VIEWER_FOV >= 55 && SHOWROOM_VIEWER_FOV <= 70);
});

test("ambient/directional defaults match the product-side values they were unified with", () => {
  assert.equal(DEFAULT_AMBIENT_INTENSITY, 0.6);
  assert.equal(DEFAULT_DIR_INTENSITY, 1.0);
});

test("contact shadow defaults are frozen and produce a visible, grounded shadow", () => {
  assert.ok(Object.isFrozen(CONTACT_SHADOW_DEFAULTS));
  assert.ok(CONTACT_SHADOW_DEFAULTS.opacity > 0 && CONTACT_SHADOW_DEFAULTS.opacity <= 1);
  assert.ok(CONTACT_SHADOW_DEFAULTS.blur > 0);
  assert.ok(CONTACT_SHADOW_DEFAULTS.far > 0);
});

test("hemisphere (ambient) sky/ground colors are valid hex and distinct", () => {
  assert.match(DEFAULT_AMBIENT_SKY_COLOR, HEX_COLOR);
  assert.match(DEFAULT_AMBIENT_GROUND_COLOR, HEX_COLOR);
  // A hemisphere light with identical sky/ground colors degenerates back into
  // a flat ambient light — the whole point of switching to it.
  assert.notEqual(DEFAULT_AMBIENT_SKY_COLOR, DEFAULT_AMBIENT_GROUND_COLOR);
});

test("key and fill light defaults are valid colors and 3-axis positions", () => {
  assert.match(DEFAULT_KEY_LIGHT_COLOR, HEX_COLOR);
  assert.match(DEFAULT_FILL_LIGHT_COLOR, HEX_COLOR);
  assert.equal(DEFAULT_KEY_LIGHT_POSITION.length, 3);
  assert.equal(DEFAULT_FILL_LIGHT_POSITION.length, 3);
  assert.ok(Object.isFrozen(DEFAULT_KEY_LIGHT_POSITION));
  assert.ok(Object.isFrozen(DEFAULT_FILL_LIGHT_POSITION));
  // Fill exists to soften the key light's shadow side, so it must be dimmer.
  assert.ok(DEFAULT_FILL_LIGHT_INTENSITY < DEFAULT_DIR_INTENSITY);
});

test("studio environment fallback intensity matches the pre-existing DefaultStudioEnvironment default (no regression for showrooms with no HDR)", () => {
  assert.equal(DEFAULT_STUDIO_ENVIRONMENT_INTENSITY, 0.35);
});
