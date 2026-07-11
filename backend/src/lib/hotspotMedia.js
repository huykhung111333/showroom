import { storageProvider } from "./storageProvider.js";

// Hotspot action.media stores a safe relative assetKey (validated at draft-save
// time by validateHotspotMedia), never a public URL. Resolve it to a servable
// URL here, at serve time, the same way model/HDR/gallery keys are resolved —
// so the frontend never has to know the storage layout.
export function resolveHotspotMediaUrls(req, hotspots) {
  const list = Array.isArray(hotspots) ? hotspots : [];
  return list.map((hotspot) => {
    if (!hotspot?.action?.media || typeof hotspot.action.media !== "object") return hotspot;
    const assetKey = hotspot.action.media.assetKey;
    let url = null;
    if (assetKey && typeof assetKey === "string") {
      try {
        url = storageProvider.resolvePublicUrl(assetKey, req);
      } catch {
        url = null;
      }
    }
    return {
      ...hotspot,
      action: {
        ...hotspot.action,
        media: { ...hotspot.action.media, url },
      },
    };
  });
}
