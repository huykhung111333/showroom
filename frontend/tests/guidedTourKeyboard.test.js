import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// ProductViewerExperience is a React component (no DOM renderer under
// node --test), so we assert on its source: the guided tour (T4.1) already
// had sequential next/prev buttons wired to moveTour/requestFocus (which
// goes through the unified T1.3 resolveTransition engine) — the only gap
// was keyboard navigation.
const source = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");

describe("ProductViewerExperience guided tour keyboard navigation (T4.1)", () => {
  it("ArrowRight/ArrowLeft advance/reverse the tour via moveTour", () => {
    assert.ok(/event\.key === "ArrowRight"/.test(source));
    assert.ok(/event\.key === "ArrowLeft"/.test(source));
    assert.ok(/moveTour\(1\)/.test(source));
    assert.ok(/moveTour\(-1\)/.test(source));
  });

  it("Escape stops the tour", () => {
    assert.ok(/event\.key === "Escape"[\s\S]{0,40}stopTour\(\)/.test(source));
  });

  it("listens in the full quick-view experience while a tour is active", () => {
    assert.ok(/if \(!tourEnabled \|\| !tourState\.active\) return undefined;/.test(source));
    assert.ok(source.includes('const quickViewFull = mode === "quick-view-full"'));
  });

  it("ignores keystrokes typed into form fields", () => {
    assert.ok(source.includes('["INPUT", "TEXTAREA", "SELECT"]'));
  });

  it("cleans up the keydown listener on unmount/deps change", () => {
    assert.ok(/window\.addEventListener\("keydown", onKeyDown\)/.test(source));
    assert.ok(/window\.removeEventListener\("keydown", onKeyDown\)/.test(source));
  });
});

describe("ProductViewerExperience guided tour sequencing (pre-existing, verified present)", () => {
  it("startTour/moveTour/stopTour drive tourState and reuse requestFocus for camera transitions", () => {
    assert.ok(source.includes("function startTour()"));
    assert.ok(source.includes("function moveTour(delta)"));
    assert.ok(source.includes("function stopTour()"));
    const moveTourBody = source.slice(source.indexOf("function moveTour(delta)"), source.indexOf("function stopTour()"));
    assert.ok(moveTourBody.includes("requestFocus(step)"), "moveTour must drive the camera via requestFocus");
  });

  it("next/previous buttons are bounded to the first/last step", () => {
    assert.ok(source.includes('disabled={tourState.index === 0}'));
    assert.ok(source.includes('disabled={tourState.index === tourSteps.length - 1}'));
  });
});
