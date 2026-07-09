// Truthy marker used in place of the removed Bearer token. It keeps the
// existing `adminApiKey` prop threading and truthiness guards working while
// the httpOnly session cookie authenticates admin API calls.
export const SESSION_SENTINEL = "__session__";

export const CSRF_HEADER_NAME = "X-CSRF-Token";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Build request headers for an admin API call: Content-Type when there's a
 * body, plus the double-submit CSRF header on unsafe methods. The CSRF token
 * comes from the login/me response body (held in memory) rather than a cookie,
 * so it works cross-site where the SPA cannot read the backend cookie.
 */
export function buildAuthHeaders({ method = "GET", adminApiKey, hasBody, csrfToken } = {}) {
  const headers = {};
  if (hasBody) headers["Content-Type"] = "application/json";
  void adminApiKey;
  if (UNSAFE_METHODS.has(String(method ?? "GET").toUpperCase()) && csrfToken) {
    headers[CSRF_HEADER_NAME] = csrfToken;
  }
  return headers;
}
