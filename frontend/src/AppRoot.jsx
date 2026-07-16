import { lazy, Suspense, useEffect, useState } from "react";

const PublicWebsite = lazy(() => import("./public/PublicWebsite"));
const AdminApp = lazy(() =>
  import("./admin/AdminApp").then((module) => ({ default: module.AdminApp })),
);
const AccountApp = lazy(() => import("./account/AccountApp"));

export function AppRoot() {
  const [location, setLocation] = useState(() => getLocation());
  const route = parseRoute(location.pathname);

  useEffect(() => {
    const handleLocationChange = () => setLocation(getLocation());
    window.addEventListener("popstate", handleLocationChange);
    window.addEventListener("app:navigate", handleLocationChange);

    return () => {
      window.removeEventListener("popstate", handleLocationChange);
      window.removeEventListener("app:navigate", handleLocationChange);
    };
  }, []);

  return (
    <Suspense fallback={<RouteLoading label="Loading page..." />}>
      {route.kind === "admin" && <AdminApp onNavigate={setPathname} />}
      {route.kind === "account" && <AccountApp pathname={location.pathname} />}
      {route.kind === "public" && <PublicWebsite />}
    </Suspense>
  );

  function setPathname() {
    setLocation(getLocation());
  }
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
