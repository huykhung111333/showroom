import { useEffect, useMemo } from "react";
import { buildListUrl, normalizeCatalogListSearch, parseCatalogListParams } from "../adminListUrlParams.js";

export function useCatalogListUrlState({ path, search, onNavigate, pageSize = 20, views, legacyDefaultState = false, legacyModalKey = "" }) {
  const normalizedSearch = useMemo(
    () => normalizeCatalogListSearch(search, { legacyDefaultState, legacyModalKey }),
    [legacyDefaultState, legacyModalKey, search],
  );
  useEffect(() => {
    if (normalizedSearch !== search) onNavigate(`${path}${normalizedSearch}`, { replace: true });
  }, [normalizedSearch, onNavigate, path, search]);
  const state = parseCatalogListParams(normalizedSearch, { pageSize, views });
  return {
    ...state,
    search: normalizedSearch,
    navigate(updates, options) {
      const target = buildListUrl(path, normalizedSearch, updates);
      if (options === undefined) onNavigate(target);
      else onNavigate(target, options);
    },
  };
}
