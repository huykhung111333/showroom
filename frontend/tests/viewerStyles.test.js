/**
 * CSS rule assertions for v2 viewer visual polish.
 * Reads index.css + showroomV2.css directly — no browser required.
 *
 * Task 3.3: hover label positioning + fade transition; crosshair dot state.
 */

import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dir = dirname(fileURLToPath(import.meta.url));
// X3 (MAINT-002) split .v2-* rules out of index.css into their own
// ownership file, loaded by ShowroomV2Viewer.jsx/ShowroomEditorPage.jsx —
// concatenate both so these source-text assertions still find them.
const css = readFileSync(join(__dir, "../src/index.css"), "utf8")
  + "\n"
  + readFileSync(join(__dir, "../src/showroom-v2/showroomV2.css"), "utf8")
  + "\n"
  + readFileSync(join(__dir, "../src/viewer/productQuickView.css"), "utf8");

/** Extract the first CSS rule block for a given selector. */
function ruleBlock(selector) {
  const open = css.indexOf(`${selector} {`);
  if (open === -1) return null;
  const close = css.indexOf("}", open);
  return css.slice(open, close + 1);
}

describe("Task 3.3 — hover label", () => {
  const viewerSource = readFileSync(join(__dir, "../src/showroom-v2/viewer/ShowroomV2Viewer.jsx"), "utf8");
  const sceneSource = readFileSync(join(__dir, "../src/showroom-v2/ShowroomV2Scene.jsx"), "utf8");

  it("uses one fixed product hint and removes the duplicate 3D title", () => {
    assert.ok(viewerSource.includes("v2-target-hint"));
    assert.ok(viewerSource.includes('role="status"'));
    assert.ok(!sceneSource.includes("v2-hover-label"));
  });

  it("shows a pointer cursor only while an eligible product is hovered", () => {
    assert.ok(viewerSource.includes("is-hovering-product"));
    const block = ruleBlock(".v2-viewer-shell.is-hovering-product canvas");
    assert.ok(block);
    assert.match(block, /cursor:\s*pointer/);
  });
});

describe("Task 3.4 — relock prompt", () => {
  it(".v2-relock-hint is vertically centered (top: 50%), not bottom-anchored", () => {
    const block = ruleBlock(".v2-relock-hint");
    assert.ok(block, ".v2-relock-hint rule not found in index.css");
    assert.match(block, /top:\s*50%/, ".v2-relock-hint must use top: 50% for vertical centering");
  });

  it(".v2-relock-hint uses translate(-50%, -50%) to center both axes", () => {
    const block = ruleBlock(".v2-relock-hint");
    assert.ok(block);
    assert.match(
      block,
      /translate\(-50%,\s*-50%\)/,
      ".v2-relock-hint must use translate(-50%, -50%) to center both axes",
    );
  });

  it("is actually rendered by ShowroomV2Viewer.jsx when needsRelockPrompt is true, not dead CSS", () => {
    const viewerSource = readFileSync(join(__dir, "../src/showroom-v2/viewer/ShowroomV2Viewer.jsx"), "utf8");
    assert.ok(viewerSource.includes("v2-relock-hint"), "ShowroomV2Viewer.jsx must render .v2-relock-hint");
    assert.ok(viewerSource.includes("needsRelockPrompt"), "must branch on needsRelockPrompt to choose the hint shown");
  });
});

describe("Task 2.2 — loading spinner", () => {
  it(".v2-loading-spinner class exists in CSS", () => {
    assert.match(css, /\.v2-loading-spinner\s*\{/, ".v2-loading-spinner CSS rule must exist");
  });

  it("@keyframes v2-spin exists for spinner animation", () => {
    assert.match(css, /@keyframes\s+v2-spin/, "@keyframes v2-spin must exist");
  });
});

describe("Task 2.1 — entry gate", () => {
  it(".v2-entry-gate CSS rule exists", () => {
    assert.match(css, /\.v2-entry-gate\s*\{/, ".v2-entry-gate CSS rule must exist");
  });

  it(".v2-entry-cta CSS rule exists for the CTA button", () => {
    assert.match(css, /\.v2-entry-cta\s*\{/, ".v2-entry-cta CSS rule must exist");
  });

  it(".v2-key-pill CSS rule exists for keyboard shortcut chips", () => {
    assert.match(css, /\.v2-key-pill\s*\{/, ".v2-key-pill CSS rule must exist");
  });

  it(".v2-entry-gate absorbs clicks (regression: pointer-events: none let clicks on the empty backdrop fall through to the canvas, silently engaging free-look via PointerLockControls' own click listener without the CTA ever being pressed)", () => {
    const block = ruleBlock(".v2-entry-gate");
    assert.ok(block, ".v2-entry-gate rule not found in index.css");
    assert.match(block, /pointer-events:\s*auto/, ".v2-entry-gate must absorb backdrop clicks, not let them pass through");
  });
});

describe("viewer asset-loading gate", () => {
  const viewerSource = readFileSync(join(__dir, "../src/showroom-v2/viewer/ShowroomV2Viewer.jsx"), "utf8");

  it(".v2-viewer-loading-overlay is fully opaque/non-interactive once not loading (regression: was previously left at opacity 0.98 with default pointer-events, so the CSS existed but never actually revealed the room)", () => {
    const open = css.indexOf(".v2-viewer-loading-overlay:not(.is-loading) {");
    assert.ok(open !== -1, ".v2-viewer-loading-overlay:not(.is-loading) rule not found");
    const block = css.slice(open, css.indexOf("}", open) + 1);
    assert.match(block, /opacity:\s*0\s*;/, "must fade fully to opacity 0, not just dim");
    assert.match(block, /pointer-events:\s*none/, "must stop blocking clicks once faded out");
  });

  it("the CSS classes are actually wired into ShowroomV2Viewer.jsx, not dead styles", () => {
    for (const cls of ["v2-viewer-loading-overlay", "is-loading", "v2-viewer-loading-content", "v2-loading-spinner"]) {
      assert.ok(viewerSource.includes(cls), `ShowroomV2Viewer.jsx must use ${cls}`);
    }
  });
});

describe("Task 3.3 — crosshair dot", () => {
  it(".v2-crosshair::before provides a dot for the default (non-active) state", () => {
    assert.match(
      css,
      /\.v2-crosshair::before/,
      ".v2-crosshair::before pseudo-element must exist for dot crosshair",
    );
  });

  it(".v2-crosshair lines are hidden by default and shown when active", () => {
    // Default state: span opacity should be 0
    const defaultSpanBlock = ruleBlock(".v2-crosshair span");
    assert.ok(defaultSpanBlock, ".v2-crosshair span rule not found");
    assert.match(
      defaultSpanBlock,
      /opacity:\s*0/,
      ".v2-crosshair spans should be opacity 0 by default (dot shows instead)",
    );
  });
});

describe("public product viewer cursor affordance", () => {
  it("uses a grab cursor on the 3D canvas and switches to grabbing while pressed", () => {
    const canvasBlock = ruleBlock(".pv-canvas");
    assert.ok(canvasBlock, ".pv-canvas rule not found in index.css");
    assert.match(canvasBlock, /cursor:\s*grab\s*;/, ".pv-canvas should communicate drag interaction");

    const activeBlock = ruleBlock(".pv-canvas:active");
    assert.ok(activeBlock, ".pv-canvas:active rule not found in index.css");
    assert.match(activeBlock, /cursor:\s*grabbing\s*;/, ".pv-canvas should switch to grabbing while pressed");

    const webglCanvasBlock = ruleBlock(".pv-canvas canvas");
    assert.ok(webglCanvasBlock, ".pv-canvas canvas rule not found in index.css");
    assert.match(webglCanvasBlock, /cursor:\s*inherit\s*;/, "the WebGL canvas should inherit the viewer cursor");
  });
});

describe("quick-view ambient background", () => {
  it("adds a CSS-only animated ambient layer behind the 3D canvas", () => {
    const block = ruleBlock(".public-product-viewer--quick-view-full .pv-canvas::before");
    assert.ok(block, "quick-view ambient canvas layer must exist");
    assert.match(block, /animation:\s*pv-quick-view-ambient/, "ambient layer must animate independently of the 3D scene");
    assert.match(css, /@keyframes\s+pv-quick-view-ambient/, "ambient keyframes must exist");
  });

  it("disables ambient motion when reduced motion is requested", () => {
    assert.match(
      css,
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*pv-canvas::before[\s\S]*animation:\s*none/,
      "ambient animation must respect prefers-reduced-motion",
    );
  });
});
