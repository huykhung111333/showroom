export function normalizeEnvironmentHdrKey(key) {
  if (typeof key !== "string") return key;
  const trimmed = key.trim();
  if (trimmed.startsWith("hdr/")) {
    return `environments/${trimmed.slice("hdr/".length)}`;
  }
  return trimmed;
}
