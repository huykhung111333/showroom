const SCENE_METRIC_KEYS = Object.freeze([
  "drawCalls",
  "fps",
  "geometries",
  "p95FrameTimeMs",
  "renderer",
  "textures",
  "triangles",
]);

export function mergeSceneMetrics(current, patch) {
  const next = { ...current, ...patch };
  return SCENE_METRIC_KEYS.every((key) => Object.is(current[key], next[key]))
    ? current
    : next;
}
