// Pure helpers for hotspot layer/group membership (schema v2 `layerId`).
// Layers have no separate registry — a layer exists exactly as long as some
// hotspot references its id. This avoids a second source of truth to keep in
// sync with the hotspots array.

export function listHotspotLayers(hotspots) {
  const list = Array.isArray(hotspots) ? hotspots : [];
  const seen = new Set();
  for (const hotspot of list) {
    const layerId = typeof hotspot?.layerId === "string" ? hotspot.layerId.trim() : "";
    if (layerId) seen.add(layerId);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

export function filterHotspotsByHiddenLayers(hotspots, hiddenLayers) {
  const list = Array.isArray(hotspots) ? hotspots : [];
  const hidden = new Set(Array.isArray(hiddenLayers) ? hiddenLayers : []);
  if (hidden.size === 0) return list;
  return list.filter((hotspot) => {
    const layerId = typeof hotspot?.layerId === "string" ? hotspot.layerId.trim() : "";
    return !layerId || !hidden.has(layerId);
  });
}
