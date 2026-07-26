import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// EditorScene/ProductViewerModel are R3F/drei components (no DOM renderer
// under node --test); structural invariants are asserted against source the
// same way frontend/tests/hotspotPin.test.js and productEnvironment.test.js
// do. See tasks/product-scene-lifecycle-architecture-plan.md T3.
const editorScene = readFileSync(new URL("../src/admin/editor/EditorScene.jsx", import.meta.url), "utf8");
const viewerModel = readFileSync(new URL("../src/viewer/ProductViewerModel.jsx", import.meta.url), "utf8");

describe("Editor Model resource-local boundary (T3)", () => {
  it("stops rendering the suspending Model subtree once the controller marks it timed out", () => {
    assert.match(editorScene, /modelUrl && !modelTimedOut/);
    assert.match(editorScene, /\(!modelUrl \|\| modelTimedOut\) && <ModelFallback/);
  });

  it("keys the retryable subtree on url + retryToken so retrying the same URL forces a fresh mount", () => {
    assert.match(editorScene, /key=\{`\$\{modelUrl\}:\$\{modelRetryToken\}`\}/);
  });

  it("clears the GLTF loader cache on error, matching the viewer's cache-invalidation adapter", () => {
    const boundaryBody = editorScene.slice(
      editorScene.indexOf("class ModelErrorBoundary"),
      editorScene.indexOf("render()", editorScene.indexOf("class ModelErrorBoundary")),
    );
    assert.match(boundaryBody, /useGLTF\.clear\?\.\(this\.props\.url\)/);
  });

  it("forwards HDR retry/timeout props down to ProductEnvironment", () => {
    assert.match(editorScene, /retryToken=\{environmentRetryToken\}/);
    assert.match(editorScene, /timedOut=\{environmentTimedOut\}/);
  });
});

describe("Viewer Model resource-local boundary (T3)", () => {
  it("stops rendering the suspending Model subtree once the controller marks it timed out", () => {
    assert.match(viewerModel, /if \(!url \|\| timedOut\) \{/);
  });

  it("keys the retryable subtree on url + retryToken so retrying the same URL forces a fresh mount", () => {
    assert.match(viewerModel, /key=\{`\$\{url\}:\$\{retryToken\}`\}/);
  });

  it("already clears the GLTF loader cache on error (the pattern the editor now mirrors)", () => {
    assert.match(viewerModel, /useGLTF\.clear\?\.\(this\.props\.url\)/);
  });
});
