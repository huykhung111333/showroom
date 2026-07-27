export function normalizePlacementIdentity(placement) {
  if (!placement || typeof placement !== "object") return placement;
  const id = placement.id ?? placement.localId;
  if (!id) return placement;
  return {
    ...placement,
    id,
    localId: placement.localId ?? id,
  };
}

export function normalizePlacementIdentities(placements) {
  return Array.isArray(placements) ? placements.map(normalizePlacementIdentity) : [];
}
