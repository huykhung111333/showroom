export function normalizeEnvironmentHdrKey(key) {
  if (typeof key !== "string") return key;
  const trimmed = key.trim();
  if (trimmed.startsWith("hdr/")) {
    return `environments/${trimmed.slice("hdr/".length)}`;
  }
  return trimmed;
}

// Single source of truth for turning an Environment catalog row (with its
// linked hdrAsset) into the HDR file that should actually be served. Prefers
// the linked Asset's key over the legacy environment.hdrUrl field, since the
// Asset is what's actually validated/READY.
export function resolveEnvironmentHdrSource(environment) {
  const hdrUrl = normalizeEnvironmentHdrKey(environment?.hdrAsset?.key ?? environment?.hdrUrl);
  const hdrReady = environment?.hdrAsset?.kind === "HDR" &&
    environment?.hdrAsset?.status === "READY" &&
    environment?.hdrAsset?.publicAvailability !== "UNAVAILABLE";
  return { hdrUrl, hdrReady };
}
