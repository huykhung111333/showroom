import assert from "node:assert/strict";
import test from "node:test";
import { resolveHotspotPinStyle } from "../src/canvas/hotspotPinStyle.js";

test("defaults to medium size, pulse animation, dot shape and no colour override", () => {
  const { className, cssVars } = resolveHotspotPinStyle();
  assert.ok(className.includes("is-size-m"));
  assert.ok(className.includes("is-anim-pulse"));
  assert.ok(className.includes("is-shape-dot"));
  assert.deepEqual(cssVars, {});
});

test("maps size, idle animation and shape to variant classes", () => {
  const { className } = resolveHotspotPinStyle({ size: "l", idleAnimation: "none", shape: "icon" });
  assert.ok(className.includes("is-size-l"));
  assert.ok(className.includes("is-anim-none"));
  assert.ok(className.includes("is-shape-icon"));
});

test("exposes a valid hex colour as the --hotspot-color custom property", () => {
  const { cssVars } = resolveHotspotPinStyle({ color: "#ff8800" });
  assert.equal(cssVars["--hotspot-color"], "#ff8800");
});

test("ignores an invalid colour", () => {
  const { cssVars } = resolveHotspotPinStyle({ color: "red" });
  assert.equal(cssVars["--hotspot-color"], undefined);
});

test("coerces unknown enum values back to defaults", () => {
  const { className } = resolveHotspotPinStyle({ size: "xl", idleAnimation: "wiggle", shape: "blob" });
  assert.ok(className.includes("is-size-m"));
  assert.ok(className.includes("is-anim-pulse"));
  assert.ok(className.includes("is-shape-dot"));
});
