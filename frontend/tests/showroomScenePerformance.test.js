import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const {
  SCENE_BUDGET,
  classifySceneHealth,
  createActiveRenderSample,
  createDefaultEditorDisplay,
  groupPlacementsForRendering,
  nextEditorViewMode,
  normalizeEditorDisplay,
  resolveEditorEnvironmentVisibility,
  shouldShowEditorBounds,
  shouldShowEditorGrid,
  shouldShowEditorHelpers,
  uniqueVisibleModelUrls,
  updateActiveRenderSample,
  visibleEditorPlacements,
} = await import("../src/showroom-v2/scenePerformance.js");
const { mergeSceneMetrics } = await import("../src/showroom-v2/sceneMetrics.js");

function placement(id, assetId = "asset-1") {
  return {
    id,
    assetId,
    asset: { kind: "MODEL", publicUrl: `https://assets.example/${assetId}.glb` },
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
  };
}

function imagePlacement(id, assetId = "image-asset-1") {
  return {
    id,
    assetId,
    asset: { kind: "IMAGE", publicUrl: `https://assets.example/${assetId}.png` },
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
  };
}

describe("scene metric state", () => {
  it("returns the same object for an idle report with no visible metric change", () => {
    const current = {
      drawCalls: 4,
      fps: null,
      geometries: 2,
      p95FrameTimeMs: null,
      renderer: "GPU",
      textures: 3,
      triangles: 120,
    };
    assert.equal(mergeSceneMetrics(current, { ...current }), current);
  });

  it("merges a real timing or renderer change", () => {
    const current = {
      drawCalls: 4,
      fps: null,
      geometries: 2,
      p95FrameTimeMs: null,
      renderer: "GPU",
      textures: 3,
      triangles: 120,
    };
    assert.deepEqual(mergeSceneMetrics(current, { fps: 58, p95FrameTimeMs: 21.4 }), {
      ...current,
      fps: 58,
      p95FrameTimeMs: 21.4,
    });
  });
});

describe("showroom scene performance helpers", () => {
  it("keeps viewer hover out of the instancing partition and recomputes changed instance bounds", () => {
    const source = readFileSync(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");
    assert.match(source, /const instancingExclusionId = selectedPlacementId;/);
    assert.match(source, /ref\.current\.computeBoundingSphere\?\.\(\);/);
  });

  it("retries an individual failed model once without retrying the whole viewer", () => {
    const source = readFileSync(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");
    assert.match(source, /const MAX_MODEL_RETRY_ATTEMPTS = 1;/);
    assert.match(source, /useGLTF\.clear\?\.\(this\.props\.url\)/);
    assert.match(source, /retryAttempts < MAX_MODEL_RETRY_ATTEMPTS/);
  });

  it("groups repeated unselected assets for instancing", () => {
    const placements = [placement("a"), placement("b"), placement("c"), placement("selected")];
    const grouped = groupPlacementsForRendering(placements, { selectedPlacementId: "selected" });

    assert.equal(grouped.instancedGroups.length, 1);
    assert.deepEqual(grouped.instancedGroups[0].placements.map((item) => item.id), ["a", "b", "c"]);
    assert.deepEqual(grouped.clonePlacements.map((item) => item.id), ["selected"]);
  });

  it("never routes IMAGE placements into the GLTF instancing path, even with 3+ copies of the same image asset", () => {
    const placements = [imagePlacement("img-a"), imagePlacement("img-b"), imagePlacement("img-c")];
    const grouped = groupPlacementsForRendering(placements);

    assert.equal(grouped.instancedGroups.length, 0);
    assert.deepEqual(grouped.clonePlacements.map((item) => item.id).sort(), ["img-a", "img-b", "img-c"]);
  });

  it("keeps small repeated groups as clones", () => {
    const grouped = groupPlacementsForRendering([placement("a"), placement("b")]);

    assert.equal(grouped.instancedGroups.length, 0);
    assert.deepEqual(grouped.clonePlacements.map((item) => item.id), ["a", "b"]);
  });

  it("keeps a selected hidden placement renderable for editor ghost helpers", () => {
    const hidden = { ...placement("hidden"), visible: false };
    const grouped = groupPlacementsForRendering([placement("a"), hidden], { selectedPlacementId: "hidden" });

    assert.deepEqual(grouped.clonePlacements.map((item) => item.id).sort(), ["a", "hidden"]);
  });

  it("filters viewport-only isolation without mutating placement data", () => {
    const placements = [placement("a"), placement("b")];
    const visible = visibleEditorPlacements(placements, { selectedPlacementId: "b", isolateSelected: true });

    assert.deepEqual(visible.map((item) => item.id), ["b"]);
    assert.equal(placements.length, 2);
  });

  it("classifies heavy scenes from placement and renderer budgets", () => {
    assert.equal(classifySceneHealth({ placements: 10, drawCalls: 20 }).level, "normal");
    assert.equal(classifySceneHealth({ placements: 80, drawCalls: 20 }).level, "heavy");
    assert.equal(classifySceneHealth({ placements: 130, drawCalls: 20 }).level, "critical");
  });

  it("classification is driven by the named SCENE_BUDGET thresholds (any metric trips it)", () => {
    // Each metric independently trips the level at its own budget boundary.
    assert.equal(classifySceneHealth({ triangles: SCENE_BUDGET.heavy.triangles }).level, "heavy");
    assert.equal(classifySceneHealth({ textures: SCENE_BUDGET.critical.textures }).level, "critical");
    assert.equal(classifySceneHealth({ drawCalls: SCENE_BUDGET.heavy.drawCalls - 1 }).level, "normal");
  });

  it("normalizes editor display modes and helper visibility", () => {
    assert.deepEqual(normalizeEditorDisplay({ mode: "Unknown", grid: false }), {
      ...createDefaultEditorDisplay(),
      grid: false,
    });
    assert.equal(nextEditorViewMode("Studio"), "Technical");
    assert.equal(nextEditorViewMode("Technical"), "Preview");
    assert.equal(shouldShowEditorGrid({ mode: "Preview", grid: true }), false);
    assert.equal(shouldShowEditorBounds({ mode: "Studio", bounds: true }), true);
    assert.equal(shouldShowEditorHelpers({ mode: "Technical", helpers: true }), true);
  });

  it("keeps the visitor boundary independent from the editor grid", () => {
    assert.deepEqual(
      resolveEditorEnvironmentVisibility({ mode: "Studio", grid: false, helpers: true }, "INFINITE_STUDIO"),
      { grid: false, visitorBoundary: true },
    );
    assert.deepEqual(
      resolveEditorEnvironmentVisibility({ mode: "Studio", grid: true, helpers: false }, "INFINITE_STUDIO"),
      { grid: true, visitorBoundary: false },
    );
    assert.deepEqual(
      resolveEditorEnvironmentVisibility({ mode: "Preview", grid: true, helpers: true }, "INFINITE_STUDIO"),
      { grid: false, visitorBoundary: false },
    );
    assert.deepEqual(
      resolveEditorEnvironmentVisibility({ mode: "Studio", grid: true, helpers: true }, "BOUNDED_ROOM"),
      { grid: true, visitorBoundary: false },
    );
  });

  it("collects unique visible model URLs for loading progress", () => {
    const hidden = { ...placement("hidden", "asset-2"), visible: false };
    const urls = uniqueVisibleModelUrls([placement("a"), placement("b"), hidden]);

    assert.deepEqual(urls, ["https://assets.example/asset-1.glb"]);
  });

  it("measures only contiguous active-render frames and discards idle gaps", () => {
    let sample = createActiveRenderSample();
    sample = updateActiveRenderSample(sample, 1_000).sample;
    sample = updateActiveRenderSample(sample, 1_016).sample;
    sample = updateActiveRenderSample(sample, 1_032).sample;

    const afterIdle = updateActiveRenderSample(sample, 5_000);
    assert.equal(afterIdle.metrics, null);
    assert.equal(afterIdle.sample.intervals.length, 0);
    assert.equal(afterIdle.sample.startedAt, 5_000);
  });

  it("reports FPS and p95 after an active render window without idle time", () => {
    let sample = createActiveRenderSample();
    let result = { sample, metrics: null };
    let metrics = null;
    for (let now = 0; now <= 520; now += 20) {
      result = updateActiveRenderSample(result.sample, now);
      metrics ??= result.metrics;
    }

    assert.equal(metrics.fps, 50);
    assert.equal(metrics.p95FrameTimeMs, 20);
  });
});
