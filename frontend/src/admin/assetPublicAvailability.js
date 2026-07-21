const DEFAULT_MAX_AGE_MS = 15 * 60 * 1000;

export function getAssetPublicAvailabilityState(asset, now = new Date(), maxAgeMs = DEFAULT_MAX_AGE_MS) {
  if (asset?.publicAvailability === "UNAVAILABLE") return { kind: "unavailable", labelKey: "assets.publicUnavailable" };
  if (asset?.publicAvailability !== "AVAILABLE" || !asset?.lastPublicVerifiedAt) return { kind: "unknown", labelKey: "assets.publicUnknown" };
  const verifiedAt = new Date(asset.lastPublicVerifiedAt);
  if (!Number.isFinite(verifiedAt.getTime()) || now - verifiedAt > maxAgeMs) return { kind: "stale", labelKey: "assets.publicStale" };
  return { kind: "available", labelKey: "assets.publicAvailable" };
}
