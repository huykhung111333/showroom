function boundsFor(placement, boundsByPlacementId) {
  const source = placement.overrides?.boundsOverride ?? boundsByPlacementId?.[placement.id] ?? {};
  const center = Array.isArray(source.center) ? source.center : [0, 0, 0];
  const size = Array.isArray(source.size) ? source.size : [1, 1, 1];
  return { center, size };
}

function coordinate(placement, boundsByPlacementId, axis, edge = "center") {
  const axisIndex = axis === "x" ? 0 : 2;
  const position = placement.position?.[axisIndex] ?? 0;
  const { center, size } = boundsFor(placement, boundsByPlacementId);
  const half = (Number(size[axisIndex]) || 1) / 2;
  const base = position + (Number(center[axisIndex]) || 0);
  return edge === "start" ? base - half : edge === "end" ? base + half : base;
}

function translatedPosition(placement, axis, delta) {
  const axisIndex = axis === "x" ? 0 : 2;
  const position = [...(placement.position ?? [0, 0, 0])];
  position[axisIndex] = round((Number(position[axisIndex]) || 0) + delta);
  return position;
}

export function alignPlacementPatches(placements, boundsByPlacementId, axis, edge = "center") {
  if (!Array.isArray(placements) || placements.length < 2) return {};
  // Ordered selection's final item is primary; use it as the intentional
  // reference instead of a surprising average/first list item.
  const target = coordinate(placements.at(-1), boundsByPlacementId, axis, edge);
  return Object.fromEntries(placements.map((placement) => [
    placement.id,
    { position: translatedPosition(placement, axis, target - coordinate(placement, boundsByPlacementId, axis, edge)) },
  ]));
}

export function distributePlacementPatches(placements, boundsByPlacementId, axis) {
  if (!Array.isArray(placements) || placements.length < 3) return {};
  const ordered = [...placements].sort((a, b) => coordinate(a, boundsByPlacementId, axis) - coordinate(b, boundsByPlacementId, axis));
  const start = coordinate(ordered[0], boundsByPlacementId, axis);
  const end = coordinate(ordered.at(-1), boundsByPlacementId, axis);
  const step = (end - start) / (ordered.length - 1);
  return Object.fromEntries(ordered.map((placement, index) => [
    placement.id,
    { position: translatedPosition(placement, axis, start + step * index - coordinate(placement, boundsByPlacementId, axis)) },
  ]));
}

function round(value) {
  return Math.round(value * 1_000_000) / 1_000_000;
}
