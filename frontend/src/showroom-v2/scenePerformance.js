export const INSTANCING_MIN_PLACEMENTS = 3;
export const EDITOR_VIEW_MODES = ["Studio", "Technical", "Preview"];

export function placementModelUrl(placement) {
  return placement?.modelUrl || placement?.asset?.publicUrl || null;
}

export function uniqueVisibleModelUrls(placements) {
  const urls = new Set();
  for (const placement of Array.isArray(placements) ? placements : []) {
    if (placement.visible === false) continue;
    const url = placementModelUrl(placement);
    if (url) urls.add(url);
  }
  return [...urls].sort();
}

export function createDefaultEditorDisplay() {
  return {
    bounds: true,
    grid: true,
    helpers: true,
    mode: "Studio",
  };
}

export function normalizeEditorDisplay(display) {
  const fallback = createDefaultEditorDisplay();
  return {
    bounds: typeof display?.bounds === "boolean" ? display.bounds : fallback.bounds,
    grid: typeof display?.grid === "boolean" ? display.grid : fallback.grid,
    helpers: typeof display?.helpers === "boolean" ? display.helpers : fallback.helpers,
    mode: EDITOR_VIEW_MODES.includes(display?.mode) ? display.mode : fallback.mode,
  };
}

export function nextEditorViewMode(mode) {
  const index = EDITOR_VIEW_MODES.indexOf(mode);
  return EDITOR_VIEW_MODES[(index + 1) % EDITOR_VIEW_MODES.length];
}

export function shouldShowEditorGrid(display) {
  const normalized = normalizeEditorDisplay(display);
  return normalized.grid && normalized.mode !== "Preview";
}

export function shouldShowEditorHelpers(display) {
  const normalized = normalizeEditorDisplay(display);
  return normalized.helpers && normalized.mode !== "Preview";
}

export function shouldShowEditorBounds(display) {
  const normalized = normalizeEditorDisplay(display);
  return normalized.bounds && normalized.mode !== "Preview";
}

export function visibleEditorPlacements(placements, { selectedPlacementId = null, isolateSelected = false } = {}) {
  const list = Array.isArray(placements) ? placements : [];
  if (!isolateSelected || !selectedPlacementId) return list;
  return list.filter((placement) => placement.id === selectedPlacementId);
}

export function groupPlacementsForRendering(placements, { selectedPlacementId = null, instancingMin = INSTANCING_MIN_PLACEMENTS } = {}) {
  const visible = (Array.isArray(placements) ? placements : []).filter((placement) => placement.visible !== false || placement.id === selectedPlacementId);
  const buckets = new Map();
  const clonePlacements = [];

  for (const placement of visible) {
    const url = placementModelUrl(placement);
    // IMAGE placements render as a textured plane, not a GLTF scene — they can
    // never go through the instancedMesh/useGLTF path below, no matter how
    // many placements share the same image asset.
    if (!url || placement.id === selectedPlacementId || placement.asset?.kind === "IMAGE") {
      clonePlacements.push(placement);
      continue;
    }
    const key = `${placement.assetId || "asset"}:${url}`;
    const bucket = buckets.get(key) ?? { key, url, placements: [] };
    bucket.placements.push(placement);
    buckets.set(key, bucket);
  }

  const instancedGroups = [];
  for (const bucket of buckets.values()) {
    if (bucket.placements.length >= instancingMin) instancedGroups.push(bucket);
    else clonePlacements.push(...bucket.placements);
  }

  return { clonePlacements, instancedGroups };
}

// Scene complexity budget (T20).
//
// PROVISIONAL thresholds — these are engineering estimates, NOT yet validated
// by on-device benchmarks. They must be calibrated against the target-device
// matrix in the remediation plan's accepted decision #12 (mid-range mobile
// visitor: ≥4 GB RAM, WebGL2, ~390×844; admin/editor: 4-core, 8 GB, integrated
// GPU, 1920×1080) before any value here is treated as authoritative. Until
// then this drives an ADVISORY warning only — it never hard-blocks publish,
// per the plan's rule "don't block content on a single metric without evidence".
// See docs/07_KNOWN_ISSUES.md → "Scene complexity budget" for the benchmark
// procedure that turns these into evidence-backed limits.
export const SCENE_BUDGET = {
  heavy: { placements: 60, drawCalls: 320, triangles: 750_000, textures: 90 },
  critical: { placements: 120, drawCalls: 650, triangles: 1_500_000, textures: 180 },
};

function exceedsAny(metrics, limits) {
  return Object.entries(limits).some(([key, limit]) => (metrics[key] ?? 0) >= limit);
}

export function classifySceneHealth({ placements = 0, drawCalls = 0, triangles = 0, textures = 0 } = {}) {
  const metrics = { placements, drawCalls, triangles, textures };
  if (exceedsAny(metrics, SCENE_BUDGET.critical)) {
    return { level: "critical", label: "Critical" };
  }
  if (exceedsAny(metrics, SCENE_BUDGET.heavy)) {
    return { level: "heavy", label: "Heavy" };
  }
  return { level: "normal", label: "Normal" };
}

export function formatMetric(value, fallback = "-") {
  if (value == null || Number.isNaN(value)) return fallback;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 100) / 10}k`;
  return String(Math.round(value));
}
