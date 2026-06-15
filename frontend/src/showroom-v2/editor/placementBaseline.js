const COMPARABLE_FIELDS = ["instanceLabel", "position", "rotation", "scale", "isInteractive", "overrides"];

export function normalizePlacement(p) {
  return {
    instanceLabel: p.instanceLabel ?? "",
    position: [...(p.position ?? [0, 0, 0])],
    rotation: [...(p.rotation ?? [0, 0, 0])],
    scale: [...(p.scale ?? [1, 1, 1])],
    isInteractive: p.isInteractive !== false,
    overrides: p.overrides ? structuredClone(p.overrides) : null,
  };
}

function arraysEqual(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
}

export function hasChanged(current, baseline) {
  if (!baseline) return false;
  const c = normalizePlacement(current);
  return (
    c.instanceLabel !== baseline.instanceLabel
    || !arraysEqual(c.position, baseline.position)
    || !arraysEqual(c.rotation, baseline.rotation)
    || !arraysEqual(c.scale, baseline.scale)
    || c.isInteractive !== baseline.isInteractive
    || JSON.stringify(c.overrides) !== JSON.stringify(baseline.overrides)
  );
}

// Re-export the field list so consumers can build a baseline object directly.
export { COMPARABLE_FIELDS };
