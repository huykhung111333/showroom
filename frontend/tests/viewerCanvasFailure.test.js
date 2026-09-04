import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  canCreateViewerWebGlContext,
  classifyViewerCanvasFailure,
  resolveViewerCanvasFailureReason,
} from "../src/showroom-v2/viewer/viewerCanvasFailure.js";

test("viewer canvas failures expose a bounded diagnostic code without retaining error text", () => {
  const diagnostic = classifyViewerCanvasFailure(
    new TypeError("Cannot read properties of undefined (reading 'render')"),
    { componentStack: "\n    at ViewerScene" },
  );

  assert.deepEqual(diagnostic, {
    code: "viewer_scene_type_error",
    component: "viewer_scene",
  });
  assert.equal("message" in diagnostic, false);
  assert.equal("stack" in diagnostic, false);
});

test("unknown canvas failures remain bounded and do not serialize error content", () => {
  const diagnostic = classifyViewerCanvasFailure(
    new Error("asset URL https://example.invalid/private.glb"),
    { componentStack: "\n    at UnknownScene" },
  );

  assert.deepEqual(diagnostic, {
    code: "canvas_unknown_error",
    component: "unknown",
  });
});

test("only a real WebGL-context creation error selects the unavailable fallback", () => {
  assert.equal(
    resolveViewerCanvasFailureReason(new Error("Error creating WebGL context.")),
    "webgl_unavailable",
  );
  assert.equal(resolveViewerCanvasFailureReason(new TypeError("scene failed")), "renderer_failed");
});

test("WebGL availability probe releases its temporary context and never throws", () => {
  let released = 0;
  const context = {
    getExtension(name) {
      return name === "WEBGL_lose_context" ? { loseContext: () => { released += 1; } } : null;
    },
  };
  const documentRef = {
    createElement: () => ({ getContext: () => context }),
  };
  assert.equal(canCreateViewerWebGlContext(documentRef), true);
  assert.equal(released, 1);
  assert.equal(canCreateViewerWebGlContext({ createElement: () => ({ getContext: () => null }) }), false);
});

test("public viewer keeps Canvas structural props stable while loading a placement", () => {
  const source = readFileSync(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");

  for (const prop of ["viewerCanvasCamera", "viewerCanvasDpr", "viewerCanvasGl", "viewerCanvasShadows"]) {
    assert.match(source, new RegExp(`const ${prop} = useMemo`));
  }
  assert.match(source, /dpr=\{viewerCanvasDpr\}/);
  assert.match(source, /gl=\{viewerCanvasGl\}/);
  assert.match(source, /shadows=\{viewerCanvasShadows\}/);
  assert.match(source, /camera=\{viewerCanvasCamera\}/);
  assert.doesNotMatch(source, /CanvasUnavailableFallback/);
  assert.doesNotMatch(source, /fallback=\{<CanvasUnavailableFallback/);
  assert.match(source, /return new WebGLRenderer\(\{ \.\.\.defaults, \.\.\.rendererOptions \}\)/);
  assert.match(source, /handleRendererFailure\(\s*resolveViewerCanvasFailureReason\(error\)/);
  assert.match(source, /useState\(\(\) => \(\s*canCreateViewerWebGlContext\(\) \? "available" : "unavailable"/);
  assert.match(source, /webglAvailability === "unavailable"/);
  assert.doesNotMatch(source, /useEffect\(\(\) => \{\s*if \(!sceneMounted \|\| rendererFailure \|\| webglAvailability/);
});
