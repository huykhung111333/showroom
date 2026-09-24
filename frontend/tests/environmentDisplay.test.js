import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_HDR_BACKGROUND_BLUR,
  resolveSolidBackgroundColor,
  shouldShowProductFloor,
  shouldShowProductGrid,
  resolveHdrBackgroundBlurriness,
  shouldShowHdrBackground,
  shouldUseShowcaseFallbackBackground,
} from "../src/viewer/environmentDisplay.js";

test("shouldShowHdrBackground follows the product environment toggle", () => {
  assert.equal(shouldShowHdrBackground({ environmentId: "catalog-studio" }, "showcase"), true);
  assert.equal(shouldShowHdrBackground({ id: "studio" }, "showcase"), true);
  assert.equal(shouldShowHdrBackground({ id: "studio", showBackground: true }, "showcase"), true);
  assert.equal(shouldShowHdrBackground({ id: "studio", showBackground: false }, "showcase"), false);
  assert.equal(shouldShowHdrBackground({ id: "studio", showBackground: true }, "orbit"), true);
  assert.equal(shouldShowHdrBackground({ id: "studio", showBackground: false }, "orbit"), false);
  assert.equal(shouldShowHdrBackground({ id: null, showBackground: true }, "showcase"), false);
});

test("solid product background hides the HDR backdrop and Showcase gradient", () => {
  const background = { mode: "solid", color: "#d9e2ec" };
  assert.equal(shouldShowHdrBackground({ id: "studio", showBackground: true }, "orbit", background), false);
  assert.equal(shouldUseShowcaseFallbackBackground({ id: "studio", showBackground: false }, "showcase", background), false);
  assert.equal(resolveSolidBackgroundColor(background, "showcase"), "#d9e2ec");
  assert.equal(resolveSolidBackgroundColor(background, "experience"), "#080a0f");
  assert.equal(shouldShowProductFloor({ visible: true }, "orbit", background), false);
  assert.equal(shouldShowProductGrid({ visible: true, showGrid: true }, "orbit", background), false);
  assert.equal(shouldShowProductFloor({ visible: true }, "orbit", { mode: "legacy" }), true);
});

test("shouldUseShowcaseFallbackBackground fills showcase when HDR backdrop is hidden", () => {
  assert.equal(shouldUseShowcaseFallbackBackground({ id: "studio", showBackground: false }, "showcase"), true);
  assert.equal(shouldUseShowcaseFallbackBackground({ id: null, showBackground: true }, "showcase"), true);
  assert.equal(shouldUseShowcaseFallbackBackground({ id: "studio", showBackground: true }, "showcase"), false);
  assert.equal(shouldUseShowcaseFallbackBackground({ id: "studio", showBackground: false }, "orbit"), false);
});

test("resolveHdrBackgroundBlurriness clamps the HDR backdrop blur amount", () => {
  assert.equal(resolveHdrBackgroundBlurriness({ backgroundBlurriness: 0 }), 0);
  assert.equal(resolveHdrBackgroundBlurriness({ backgroundBlurriness: 0.7 }), 0.7);
  assert.equal(resolveHdrBackgroundBlurriness({ backgroundBlurriness: -1 }), 0);
  assert.equal(resolveHdrBackgroundBlurriness({ backgroundBlurriness: 2 }), 1);
  assert.equal(resolveHdrBackgroundBlurriness({}), DEFAULT_HDR_BACKGROUND_BLUR);
  assert.equal(resolveHdrBackgroundBlurriness({ backgroundBlurriness: "not-a-number" }), DEFAULT_HDR_BACKGROUND_BLUR);
});
