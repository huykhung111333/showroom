export const DEFAULT_TRANSFORM_SNAP = Object.freeze({
  enabled: true,
  translate: 0.25,
  rotate: Math.PI / 12,
  scale: 0.1,
});

export function normalizeTransformSnap(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    enabled: source.enabled !== false,
    translate: validStep(source.translate, DEFAULT_TRANSFORM_SNAP.translate),
    rotate: validStep(source.rotate, DEFAULT_TRANSFORM_SNAP.rotate),
    scale: validStep(source.scale, DEFAULT_TRANSFORM_SNAP.scale),
  };
}

export function snapTransformVector(vector, step, { bypass = false, min } = {}) {
  if (!Array.isArray(vector) || bypass) return vector;
  return vector.map((value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return value;
    const snapped = Math.round(number / step) * step;
    return min == null ? round(snapped) : Math.max(min, round(snapped));
  });
}

export function snapPlacementTransformPatch(patch, snap, { bypass = false, minScale = 0.01 } = {}) {
  if (!snap?.enabled || bypass || !patch || typeof patch !== "object") return patch;
  return {
    ...patch,
    ...(patch.position ? { position: snapTransformVector(patch.position, snap.translate) } : {}),
    ...(patch.rotation ? { rotation: snapTransformVector(patch.rotation, snap.rotate) } : {}),
    ...(patch.scale ? { scale: snapTransformVector(patch.scale, snap.scale, { min: minScale }) } : {}),
  };
}

function validStep(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function round(value) {
  return Math.round(value * 1_000_000) / 1_000_000;
}
