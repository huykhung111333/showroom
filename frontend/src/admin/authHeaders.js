// Truthy marker used in place of a Bearer token once auth moves to the
// httpOnly session cookie. It keeps the existing `adminApiKey` prop threading
// (and its truthiness guards) working while telling the API layer NOT to send
// an Authorization header — the session cookie authenticates instead.
export const SESSION_SENTINEL = "__session__";

export const CSRF_COOKIE_NAME = "showroom_csrf";
export const CSRF_HEADER_NAME = "X-CSRF-Token";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function readCsrfToken(cookieString) {
  const match = String(cookieString ?? "").match(
    new RegExp(`${CSRF_COOKIE_NAME}=([^;]+)`),
  );
  return match ? match[1] : null;
}

/**
 * Build request headers for an admin API call: Content-Type when there's a
 * body, a legacy Bearer token only for a real key (never the session
 * sentinel), and the double-submit CSRF header on unsafe methods.
 */
export function buildAuthHeaders({ method = "GET", adminApiKey, hasBody, cookieString } = {}) {
  const headers = {};
  if (hasBody) headers["Content-Type"] = "application/json";
  if (adminApiKey && adminApiKey !== SESSION_SENTINEL) {
    headers.Authorization = `Bearer ${adminApiKey}`;
  }
  if (UNSAFE_METHODS.has(String(method ?? "GET").toUpperCase())) {
    const csrf = readCsrfToken(cookieString);
    if (csrf) headers[CSRF_HEADER_NAME] = csrf;
  }
  return headers;
}
