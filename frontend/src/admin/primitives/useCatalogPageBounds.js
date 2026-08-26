import { useEffect, useRef } from "react";

// Keeps a shared list URL on a real page when rows disappear after a mutation
// or the user opens an old deep link. The replacement preserves every other
// catalog query parameter through the caller's navigate adapter.
export function useCatalogPageBounds({ hasLoadedResponse, total, itemCount, offset, limit, navigate }) {
  const lastRedirectRef = useRef(null);

  useEffect(() => {
    if (!hasLoadedResponse || itemCount > 0 || offset <= 0) {
      lastRedirectRef.current = null;
      return;
    }
    const lastOffset = total > 0 ? Math.floor((total - 1) / limit) * limit : 0;
    if (lastOffset === offset || lastRedirectRef.current === lastOffset) return;

    lastRedirectRef.current = lastOffset;
    navigate({ offset: lastOffset > 0 ? String(lastOffset) : "" }, { replace: true });
  }, [hasLoadedResponse, itemCount, limit, navigate, offset, total]);
}
