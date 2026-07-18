import { lazy, Suspense, useCallback, useEffect, useState } from "react";

const PublicWebsite = lazy(() => import("./public/PublicWebsite"));
const AdminApp = lazy(() =>
  import("./admin/AdminApp").then((module) => ({ default: module.AdminApp })),
);
const AccountApp = lazy(() => import("./account/AccountApp"));

// Single source of truth for the URL: both the admin and public trees read
// `location` and call `navigate` from here rather than each keeping their own
// popstate listener, so a browser back/forward always lands on state that
// matches what actually reverted in the address bar.
export function AppRoot() {
  const [location, setLocation] = useState(() => getLocation());
  const route = parseRoute(location.pathname);

  useEffect(() => {
    const handlePopState = () => setLocation(getLocation());
    const handleAppNavigate = () => setLocation(getLocation());
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("app:navigate", handleAppNavigate);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("app:navigate", handleAppNavigate);
    };
  }, []);

  const navigate = useCallback((path, { replace = false } = {}) => {
    const url = new URL(path, window.location.origin);
    window.history[replace ? "replaceState" : "pushState"](null, "", url);
    setLocation({ pathname: url.pathname, search: url.search });
  }, []);

  return (
    <Suspense fallback={<RouteLoading label="Loading page..." />}>
      {route.kind === "admin" && <AdminApp location={location} navigate={navigate} />}
      {route.kind === "account" && <AccountApp pathname={location.pathname} />}
      {route.kind === "public" && <PublicWebsite />}
    </Suspense>
  );
}

function getLocation() {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
  };
}

function parseRoute(pathname) {
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return { kind: "admin" };
  }

  if (pathname === "/account" || pathname.startsWith("/account/")) {
    return { kind: "account" };
  }

  return { kind: "public" };
}

function RouteLoading({ label }) {
  return (
    <div className="route-loading" role="status">
      {label}
    </div>
  );
}
