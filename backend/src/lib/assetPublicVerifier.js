const DEFAULT_TIMEOUT_MS = 8_000;

function safeError(code) {
  return { code, message: "Public asset is not reachable" };
}

function responseResult(response, expected) {
  if (!response.ok) return { availability: "UNAVAILABLE", error: safeError(`PUBLIC_HTTP_${response.status}`) };
  const totalFromRange = /\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1];
  const contentLength = Number(totalFromRange ?? response.headers.get("content-length"));
  if (expected.sizeBytes != null && Number.isFinite(contentLength) && contentLength !== Number(expected.sizeBytes)) {
    return { availability: "UNAVAILABLE", error: safeError("PUBLIC_SIZE_MISMATCH") };
  }
  const contentType = response.headers.get("content-type") ?? null;
  if (expected.mimeType && contentType && !contentType.toLowerCase().startsWith(expected.mimeType.toLowerCase().split(";")[0])) {
    return { availability: "UNAVAILABLE", error: safeError("PUBLIC_MIME_MISMATCH") };
  }
  return {
    availability: "AVAILABLE",
    etag: response.headers.get("etag")?.replace(/^"|"$/g, "") ?? null,
    error: null,
  };
}

/** Verify the exact URL visitors use, not merely the private storage object. */
export async function verifyPublicAsset(asset, { resolvePublicUrl, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const url = resolvePublicUrl?.(asset.key);
  if (!url) return { availability: "UNKNOWN", etag: null, error: safeError("PUBLIC_ORIGIN_UNCONFIGURED") };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const expected = { sizeBytes: asset.sizeBytes, mimeType: asset.mimeType };
  try {
    let response = await fetchImpl(url, { method: "HEAD", signal: controller.signal });
    if ([405, 501].includes(response.status)) {
      response = await fetchImpl(url, { method: "GET", headers: { Range: "bytes=0-0" }, signal: controller.signal });
    }
    return responseResult(response, expected);
  } catch {
    return { availability: "UNAVAILABLE", etag: null, error: safeError("PUBLIC_ORIGIN_UNREACHABLE") };
  } finally {
    clearTimeout(timeout);
  }
}

export function isPublicVerificationFresh(asset, now = new Date(), maxAgeMs = 15 * 60 * 1000) {
  return asset.publicAvailability === "AVAILABLE" && asset.lastPublicVerifiedAt instanceof Date && now - asset.lastPublicVerifiedAt <= maxAgeMs;
}
