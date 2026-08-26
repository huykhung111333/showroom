import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  invalidateAdminListCache,
  readAdminListCache,
  writeAdminListCache,
} from "./adminListCache.js";

// Owns the server-state lifecycle shared by full-height Admin resource lists.
// Page components keep their resource-specific columns, filters and mutations.
export function useAdminResourceList({ adminApiKey, cacheScope = null, list, search, loadPage }) {
  const cachedResponse = cacheScope ? readAdminListCache({ scope: cacheScope, list, search }) : null;
  const [responseState, setResponseState] = useState(() => ({
    search: cachedResponse ? search : null,
    requestKey: null,
    value: cachedResponse,
  }));
  const [reloadNonce, setReloadNonce] = useState(0);
  const [errorState, setErrorState] = useState(null);
  const latestSearchRef = useRef(search);
  const requestGenerationRef = useRef(0);
  const activeRequestRef = useRef(null);
  useLayoutEffect(() => {
    latestSearchRef.current = search;
  }, [search]);
  const requestKey = `${search}:${reloadNonce}`;
  const error = errorState?.requestKey === requestKey ? errorState.value : null;
  // Cache is keyed by the full URL query. Derive the visible response from
  // that key so back/forward never briefly renders the previous query's rows.
  const visibleResponse = cachedResponse ?? (responseState.search === search ? responseState.value : null);
  const hasLoadedResponse = Boolean(visibleResponse);
  const loading = responseState.requestKey !== requestKey;

  const applyResponse = useCallback((response, { responseSearch, responseKey, generation }) => {
    const normalized = { data: response.data, total: response.total };
    // Background polls and manual refreshes may finish after the user changes
    // query/page or a mutation invalidates the list. Never let an obsolete
    // response update either the visible rows or its cache entry.
    if (latestSearchRef.current !== responseSearch || requestGenerationRef.current !== generation) return normalized;
    if (cacheScope) writeAdminListCache({ scope: cacheScope, list, search: responseSearch, value: normalized });
    setResponseState({ search: responseSearch, requestKey: responseKey, value: normalized });
    setErrorState(null);
    return normalized;
  }, [cacheScope, list]);

  useEffect(() => {
    const controller = new AbortController();
    const generation = requestGenerationRef.current + 1;
    requestGenerationRef.current = generation;
    activeRequestRef.current = controller;
    const responseSearch = search;
    loadPage({ adminApiKey, signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) applyResponse(response, { responseSearch, responseKey: requestKey, generation });
      })
      .catch((loadError) => {
        if (!controller.signal.aborted && loadError.name !== "AbortError" && latestSearchRef.current === responseSearch && requestGenerationRef.current === generation) {
          setErrorState({ requestKey, value: loadError });
          setResponseState({ search: responseSearch, requestKey, value: null });
        }
      });

    return () => {
      controller.abort();
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
    };
  }, [adminApiKey, applyResponse, loadPage, requestKey, search]);

  const retry = useCallback(() => {
    setReloadNonce((current) => current + 1);
  }, []);

  const dismissError = useCallback(() => {
    setErrorState(null);
  }, []);

  const refresh = useCallback(async () => {
    activeRequestRef.current?.abort();
    const controller = new AbortController();
    const generation = requestGenerationRef.current + 1;
    requestGenerationRef.current = generation;
    activeRequestRef.current = controller;
    const responseSearch = search;
    try {
      const response = await loadPage({ adminApiKey, signal: controller.signal });
      if (controller.signal.aborted) return null;
      return applyResponse(response, { responseSearch, responseKey: requestKey, generation });
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
    }
  }, [adminApiKey, applyResponse, loadPage, requestKey, search]);

  const invalidateCache = useCallback(() => {
    requestGenerationRef.current += 1;
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    if (cacheScope) invalidateAdminListCache({ scope: cacheScope, list });
    setErrorState(null);
    setResponseState((current) => (
      current.search === search ? { ...current, requestKey, value: current.value } : current
    ));
    // A mutation can make an optimistic row ineligible for the active server
    // filter. Advance the request key so the shared lifecycle reloads it while
    // keeping the current rows visible until the authoritative result arrives.
    setReloadNonce((current) => current + 1);
  }, [cacheScope, list, requestKey, search]);

  return {
    items: visibleResponse?.data ?? [],
    total: visibleResponse?.total ?? 0,
    setItems: (updater) => setResponseState((current) => {
      if (current.search !== search || !current.value) return current;
      const data = typeof updater === "function" ? updater(current.value.data) : updater;
      return { ...current, value: { ...current.value, data } };
    }),
    setTotal: (updater) => setResponseState((current) => {
      if (current.search !== search || !current.value) return current;
      const total = typeof updater === "function" ? updater(current.value.total) : updater;
      return { ...current, value: { ...current.value, total } };
    }),
    error,
    hasLoadedResponse,
    initialLoading: loading && !hasLoadedResponse,
    refreshing: loading && hasLoadedResponse,
    retry,
    dismissError,
    refresh,
    invalidateCache,
  };
}
