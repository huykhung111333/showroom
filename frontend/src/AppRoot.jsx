import { lazy, Suspense, useEffect, useState } from "react";

const PublicWebsite = lazy(() => import("./public/PublicWebsite"));
const ShowroomBootstrap = lazy(() =>
  import("./ShowroomBootstrap").then((module) => ({
    default: module.ShowroomBootstrap,
  })),
);
const AdminApp = lazy(() =>
  import("./admin/AdminApp").then((module) => ({ default: module.AdminApp })),
);
const ShowroomV2Viewer = lazy(() =>
  import("./showroom-v2/viewer/ShowroomV2Viewer").then((m) => ({ default: m.ShowroomV2Viewer })),
);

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
      {route.kind === "showroom" && (
        <ShowroomBootstrap requestedProductId={route.productId} />
      )}
      {route.kind === "showroom-v2" && (
        <ShowroomV2Viewer
          key={`${route.id}:${route.previewToken ?? ""}`}
          showroomId={route.id}
          previewToken={route.previewToken}
        />
      )}
      {route.kind === "public" && <PublicWebsite />}
    </Suspense>
  );

  function setPathname() {
    setLocation(getLocation());
  }
}

function getLocation() {
  const legacyProductId =
    window.location.pathname === "/"
      ? new URLSearchParams(window.location.search).get("product")
      : null;

  if (legacyProductId) {
    const params = new URLSearchParams(window.location.search);
    params.delete("product");
    const search = params.size > 0 ? `?${params}` : "";
    window.history.replaceState(
      null,
      "",
      `/showroom/${encodeURIComponent(legacyProductId)}${search}`,
    );
  }

  return {
    pathname: window.location.pathname,
    search: window.location.search,
  };
}

function parseRoute(pathname) {
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return { kind: "admin" };
  }

  const showroomMatch = pathname.match(/^\/showroom\/([^/]+)\/?$/);
  if (showroomMatch) {
    return {
      kind: "showroom",
      productId: decodeURIComponent(showroomMatch[1]),
    };
  }

  const showroomV2Match = pathname.match(/^\/showrooms\/([^/]+)\/?$/);
  if (showroomV2Match) {
    const search = new URLSearchParams(window.location.search);
    return {
      kind: "showroom-v2",
      id: decodeURIComponent(showroomV2Match[1]),
      previewToken: search.get("preview") ?? undefined,
    };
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
