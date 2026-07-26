import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// ProductEditorCanvas/ProductViewerExperience are R3F-adjacent components (no
// DOM renderer under node --test); recovery-UX invariants are asserted
// against source the same way frontend/tests/hotspotPin.test.js and
// productEnvironment.test.js do. See T6 in
// tasks/product-scene-lifecycle-architecture-plan.md.
const editorCanvas = readFileSync(new URL("../src/admin/editor/ProductEditorCanvas.jsx", import.meta.url), "utf8");
const viewerExperience = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");

describe("Product Editor recovery UX (T6)", () => {
  it("offers a retry action on model failure that calls the lifecycle controller, not a page reload", () => {
    assert.match(editorCanvas, /handleRetryModel = useCallback\(\(\) => \{[\s\S]*?lifecycle\.retryResource\("model"\)/);
    assert.match(editorCanvas, /onClick=\{handleRetryModel\}/);
    // The retry button only renders inside the showLoadError branch, not
    // behind a full-page reload or a `window.location` call anywhere in the file.
    assert.doesNotMatch(editorCanvas, /window\.location\.(reload|href)/);
  });

  it("shows HDR degradation as a non-blocking status-bar indicator, not a blocking overlay", () => {
    assert.match(editorCanvas, /environmentTimedOut && \(/);
    assert.match(editorCanvas, /pe-canvas-status-degraded/);
    // It lives in the statusbar row, never inside the modal-style error overlay.
    const statusbarBlock = editorCanvas.slice(
      editorCanvas.indexOf('className="pe-canvas-statusbar"'),
      editorCanvas.indexOf("</div>", editorCanvas.indexOf('className="pe-canvas-statusbar"')),
    );
    assert.match(statusbarBlock, /environmentDegraded/);
  });

  it("still lets the scene remain interactive while degraded (no early-return that hides OrbitControls)", () => {
    // "degraded" must never be treated the same as "failed" for showLoadError.
    assert.match(editorCanvas, /showLoadError = modelUrl && sceneState\.status === "failed"/);
  });
});

describe("Product Viewer recovery UX (T6)", () => {
  it("exposes a lifecycle-controller retry action for the modes that have no other recovery path", () => {
    assert.match(viewerExperience, /handleRetryModel = useCallback\(\(\) => \{[\s\S]*?lifecycle\.retryResource\("model"\)/);
    // quick-view intentionally does NOT get a second retry button here: it
    // already has a working, E2E-tested retry story at the app level
    // (PublicWebsite.jsx's retry() bumps a nonce and remounts the session),
    // and duplicating it broke that exact test (two identically-labeled
    // buttons, a Playwright strict-mode violation) — caught by a live E2E
    // run, not by this file's own source-text assertions.
    const quickViewOverlay = viewerExperience.slice(
      viewerExperience.indexOf("{quickView && modelLoadError"),
      viewerExperience.indexOf("{quickView && modelLoadError") + 800,
    );
    assert.doesNotMatch(quickViewOverlay, /handleRetryModel/);
  });

  it("offers the same retry action inline in the full viewer's info panel warning", () => {
    const panelBody = viewerExperience.slice(
      viewerExperience.indexOf("function ViewerInfoPanel"),
      viewerExperience.indexOf("function isUsableColorVariant"),
    );
    assert.match(panelBody, /onRetryModel/);
    assert.match(panelBody, /pv-retry-inline/);
  });

  it("shows HDR degradation as a non-blocking warning distinct from a hard model failure", () => {
    const panelBody = viewerExperience.slice(
      viewerExperience.indexOf("function ViewerInfoPanel"),
      viewerExperience.indexOf("function isUsableColorVariant"),
    );
    assert.match(panelBody, /environmentDegraded/);
    assert.match(panelBody, /!modelLoadError && environmentDegraded/);
  });

  it("degradation never gates modelReady (interaction stays available)", () => {
    assert.match(viewerExperience, /modelReady = !product\.modelUrl \|\| \["ready", "degraded", "failed"\]\.includes\(sceneState\.status\)/);
  });
});
