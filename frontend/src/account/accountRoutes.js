const ACCOUNT_ROUTES = new Map([
  ["/account", "home"],
  ["/account/", "home"],
  ["/account/login", "login"],
  ["/account/register", "register"],
  ["/account/verify-email", "verify-email"],
  ["/account/forgot-password", "forgot-password"],
  ["/account/reset-password", "reset-password"],
  ["/account/profile", "profile"],
  ["/account/security", "security"],
  ["/account/favorites", "favorites"],
  ["/account/recently-viewed", "recently-viewed"],
  ["/account/community", "community"],
  ["/account/privacy", "privacy"],
]);

export const ACCOUNT_ROUTE_KINDS = Object.freeze([
  ...new Set(ACCOUNT_ROUTES.values()),
  "not-found",
]);

export function parseAccountRoute(pathname) {
  const kind = ACCOUNT_ROUTES.get(pathname);
  if (kind) return { kind };
  if (pathname.startsWith("/account/")) return { kind: "not-found" };
  return null;
}

export function navigateAccount(path, { replace = false } = {}) {
  const method = replace ? "replaceState" : "pushState";
  window.history[method]({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
