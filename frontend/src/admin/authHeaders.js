// Truthy marker used in place of a Bearer token once auth moves to the
// httpOnly session cookie. It keeps the existing `adminApiKey` prop threading
// (and its truthiness guards) working while telling the API layer NOT to send
// an Authorization header — the session cookie authenticates instead.
export const SESSION_SENTINEL = "__session__";

export const CSRF_HEADER_NAME = "X-CSRF-Token";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Build request headers for an admin API call: Content-Type when there's a
 * body, a legacy Bearer token only for a real key (never the session
 * sentinel), and the double-submit CSRF header on unsafe methods. The CSRF
 * token comes from the login/me response body (held in memory) rather than a
 * cookie, so it works cross-site where the SPA cannot read the backend cookie.
 */
export function buildAuthHeaders({ method = "GET", adminApiKey, hasBody, csrfToken } = {}) {
  const headers = {};
  if (hasBody) headers["Content-Type"] = "application/json";
  if (adminApiKey && adminApiKey !== SESSION_SENTINEL) {
    headers.Authorization = `Bearer ${adminApiKey}`;
  }
  if (UNSAFE_METHODS.has(String(method ?? "GET").toUpperCase()) && csrfToken) {
    headers[CSRF_HEADER_NAME] = csrfToken;
  }
  return headers;
}
