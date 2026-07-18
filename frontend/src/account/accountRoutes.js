const ACCOUNT_ROUTES = new Map([
  ["/account", "home"],
  ["/account/", "home"],
  ["/account/login", "login"],
  ["/account/register", "register"],
  ["/account/profile", "profile"],
  ["/account/security", "security"],
  ["/account/favorites", "favorites"],
  ["/account/recently-viewed", "recently-viewed"],
  ["/account/privacy", "privacy"],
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
