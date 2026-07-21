import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_HDR_BACKGROUND_BLUR,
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
