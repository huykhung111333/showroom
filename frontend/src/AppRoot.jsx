import { useEffect, useMemo, useState } from "react";
import { AdminApp } from "./admin/AdminApp";
import { ShowroomBootstrap } from "./ShowroomBootstrap";

export function AppRoot() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const isAdminRoute = useMemo(() => pathname.startsWith("/admin"), [pathname]);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  if (isAdminRoute) {
    return <AdminApp onNavigate={setPathname} />;
  }

  return <ShowroomBootstrap />;
}
