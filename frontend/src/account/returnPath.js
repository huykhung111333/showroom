const FALLBACK_PATH = "/account";
const ACCOUNT_PATHS = new Set([
  "/account",
  "/account/login",
  "/account/register",
  "/account/verify-email",
  "/account/forgot-password",
  "/account/reset-password",
  "/account/profile",
  "/account/security",
  "/account/favorites",
  "/account/recently-viewed",
  "/account/community",
  "/account/privacy",
]);
const QUERY_KEYS = {
  "/products": new Set(["q", "category", "material", "sort", "order", "page"]),
  "/showrooms": new Set(["q", "type", "sort", "order", "page"]),
};
const SENSITIVE_QUERY_KEY = /(?:token|code|state|nonce|secret|password|key|preview)/i;

export function normalizeReturnTo(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.length > 2_000 || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return FALLBACK_PATH;

  let url;
  try {
    url = new URL(raw, "https://showroom.invalid");
  } catch {
    return FALLBACK_PATH;
  }
  if (url.origin !== "https://showroom.invalid" || !isAllowedPath(url.pathname) || !isAllowedQuery(url)) return FALLBACK_PATH;
  return `${url.pathname}${url.search}`;
}

export function currentReturnTo(location = window.location) {
  return normalizeReturnTo(`${location.pathname}${location.search}`);
}

export function withReturnTo(path, returnTo) {
  const normalized = normalizeReturnTo(returnTo);
  if (normalized === FALLBACK_PATH) return path;
  const url = new URL(path, "https://showroom.invalid");
  url.searchParams.set("returnTo", normalized);
  return `${url.pathname}${url.search}`;
}

function isAllowedPath(pathname) {
  return ACCOUNT_PATHS.has(pathname)
    || pathname === "/"
    || pathname === "/products"
    || pathname === "/showrooms"
    || /^\/(?:products|showrooms)\/[A-Za-z0-9_-]+$/.test(pathname);
}

function isAllowedQuery(url) {
  const allowedKeys = QUERY_KEYS[url.pathname] ?? (url.pathname.startsWith("/showrooms/") ? new Set(["product"]) : new Set());
  for (const [key, value] of url.searchParams) {
    if (!allowedKeys.has(key) || SENSITIVE_QUERY_KEY.test(key) || value.length > 200) return false;
  }
  return true;
}
