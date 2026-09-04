import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolveComposerSamples, resolveShowroomPostProcessing } from "../src/showroom-v2/showroomPostProcessingPolicy.js";
import {
  createGtaoVisibilityController,
  shouldExcludeMeshFromGtao,
} from "../src/showroom-v2/postProcessingVisibility.js";
import {
  disposePipeline,
  resizePipeline,
} from "../src/showroom-v2/postProcessingLifecycle.js";

test("post-processing obeys both saved config and device quality", () => {
  const effects = {
    enabled: true,
    ambientOcclusion: { enabled: true, intensity: 0.8 },
    bloom: { enabled: true, strength: 0.2, radius: 0.3, threshold: 1.1 },
  };
  assert.deepEqual(resolveShowroomPostProcessing(effects, {
    postProcessingEnabled: true,
    ambientOcclusionEnabled: true,
    bloomEnabled: false,
    composerSamples: 4,
    postProcessingSamples: 8,
  }), {
    enabled: true,
    composerSamples: 4,
    ambientOcclusion: { enabled: true, intensity: 0.8, samples: 8 },
    bloom: { enabled: false, strength: 0.2, radius: 0.3, threshold: 1.1 },
  });
  assert.equal(resolveShowroomPostProcessing(effects, {
    postProcessingEnabled: false,
  }).enabled, false);
});

test("no-op post-processing is bypassed so the canvas keeps native MSAA", () => {
  assert.equal(resolveShowroomPostProcessing({
    enabled: true,
    ambientOcclusion: { enabled: false },
    bloom: { enabled: false },
  }, {
    postProcessingEnabled: true,
    ambientOcclusionEnabled: true,
    bloomEnabled: true,
  }).enabled, false);
});

test("composer MSAA is finite, non-negative, integral, and GPU-capped", () => {
  assert.equal(resolveComposerSamples(8, 4), 4);
  assert.equal(resolveComposerSamples(3.8, 8), 4);
  assert.equal(resolveComposerSamples(-2, 8), 0);
  assert.equal(resolveComposerSamples(Number.NaN, 8), 0);
});

test("editor and viewer mount the same post-processing pipeline and quality shadow gate", () => {
  const editorViewport = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorViewport.jsx", import.meta.url), "utf8");
  const editor = readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorSceneRuntime.jsx", import.meta.url), "utf8");
  const viewer = readFileSync(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");
  assert.match(editorViewport, /<ShowroomEditorSceneRuntime/);
  for (const source of [editor, viewer]) {
    assert.match(source, /<ShowroomPostProcessing/);
    assert.match(source, /allowShadows=\{quality\.shadowEnabled\}/);
  }
});

test("viewer releases native MSAA and stencil buffers for constrained devices while the composer keeps its own bounded MSAA", () => {
  const viewer = readFileSync(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");
  const pipeline = readFileSync(new URL("../src/showroom-v2/ShowroomPostProcessingPipeline.jsx", import.meta.url), "utf8");
  assert.match(viewer, /const viewerCanvasGl = useMemo\(\(\) => \{[\s\S]*antialias: quality\.tier !== "constrained",[\s\S]*alpha: false,[\s\S]*stencil: false,/);
  assert.match(viewer, /gl=\{viewerCanvasGl\}/);
  assert.match(pipeline, /new WebGLRenderTarget/);
  assert.match(pipeline, /samples:\s*resolveComposerSamples/);
});

test("AO bridge excludes glass and invisible hit proxies independent of shadow mode", () => {
  const glass = fakeObject({ isMesh: true, material: { transparent: true, opacity: 0.4 } });
  const wall = fakeObject({ isMesh: true, material: { transparent: false, opacity: 1 } });
  const hitProxy = fakeObject({
    isMesh: true,
    material: { visible: false },
    userData: { placementHitProxy: true },
  });
  const scene = fakeObject({ children: [glass, wall, hitProxy] });
  const controller = createGtaoVisibilityController(scene);

  assert.equal(shouldExcludeMeshFromGtao(glass), true);
  assert.equal(shouldExcludeMeshFromGtao(hitProxy), true);
  assert.equal(shouldExcludeMeshFromGtao(wall), false);
  assert.throws(() => controller.render(() => {
    assert.equal(glass.visible, false);
    assert.equal(wall.visible, true);
    assert.equal(hitProxy.visible, false);
    throw new Error("render failed");
  }), /render failed/);
  assert.equal(glass.visible, true);
  assert.equal(wall.visible, true);
  assert.equal(hitProxy.visible, true);
  controller.dispose();
});

test("AO bridge caches exclusions and observes added scene nodes without a per-frame traversal", () => {
  const glass = fakeObject({ isMesh: true, material: { transparent: true, opacity: 0.5 } });
  const scene = fakeObject({ children: [glass] });
  const controller = createGtaoVisibilityController(scene);
  const traversalsAfterSetup = scene.traversalCount;

  controller.render(() => assert.equal(glass.visible, false));
  controller.render(() => assert.equal(glass.visible, false));
  assert.equal(scene.traversalCount, traversalsAfterSetup);

  const addedProxy = fakeObject({
    isMesh: true,
    material: { visible: false },
    userData: { placementHitProxy: true },
  });
  scene.children.push(addedProxy);
  scene.dispatch("childadded", { child: addedProxy });
  controller.render(() => assert.equal(addedProxy.visible, false));
  controller.dispose();
});

test("post-processing resize updates DPR before allocating the new composer size", () => {
  const calls = [];
  const composer = {
    setPixelRatio(value) {
      calls.push(["pixelRatio", value]);
    },
    setSize(width, height) {
      calls.push(["size", width, height]);
    },
  };

  resizePipeline({ composer }, { getPixelRatio: () => 1.5 }, { width: 1280, height: 720 });

  assert.deepEqual(calls, [
    ["pixelRatio", 1.5],
    ["size", 1280, 720],
  ]);
});

test("post-processing cleanup releases visibility hooks, passes and composer targets once", () => {
  const disposed = [];
  const disposable = (name) => ({ dispose: () => disposed.push(name) });
  const pipeline = {
    ambientOcclusionPass: disposable("ao"),
    bloomPass: disposable("bloom"),
    composer: disposable("composer"),
    gtaoVisibilityController: disposable("visibility"),
    outputPass: disposable("output"),
  };

  disposePipeline(pipeline);

  assert.deepEqual(disposed, ["visibility", "ao", "bloom", "output", "composer"]);
});

function fakeObject({
  children = [],
  isMesh = false,
  material,
  userData = {},
} = {}) {
  const listeners = new Map();
  return {
    children,
    isMesh,
    material,
    traversalCount: 0,
    userData,
    visible: true,
    addEventListener(type, listener) {
      const entries = listeners.get(type) ?? new Set();
      entries.add(listener);
      listeners.set(type, entries);
    },
    dispatch(type, event) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    traverse(visit) {
      this.traversalCount += 1;
      visit(this);
      for (const child of this.children) child.traverse(visit);
    },
  };
}
