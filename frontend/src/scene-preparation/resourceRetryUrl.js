/**
 * THREE.js's FileLoader keeps its own per-URL in-flight-request map,
 * entirely separate from drei's loader cache (useGLTF.clear/
 * useEnvironment.clear only clear that outer layer): a request that never
 * settles (hangs forever, neither resolves nor rejects) leaves that map
 * entry stuck forever, so even a freshly re-invoked loader call for the
 * *same* URL just queues onto the same stuck request instead of issuing a
 * new one — found via a real E2E timeout+retry test, not the fake-timer
 * unit tests. Appending a retry-scoped cache-buster makes each retry
 * attempt target a distinct URL, bypassing both that internal map and
 * drei's own URL-keyed cache without needing to reach into either.
 */
export function withRetryCacheBuster(url, attemptId) {
  if (!url || !attemptId) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}__retry=${attemptId}`;
}
