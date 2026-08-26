import { useCallback, useEffect, useState } from "react";
import { buildListUrl } from "../adminListUrlParams.js";

const DEFAULT_SEARCH_DEBOUNCE_MS = 300;

// Keeps a text search responsive locally while retaining URL-backed list state.
export function useAdminListSearch({ query, search, path, onNavigate, delay = DEFAULT_SEARCH_DEBOUNCE_MS }) {
  const [draft, setDraft] = useState(() => ({ query, value: query }));
  const queryInput = draft.query === query ? draft.value : query;
  const setQueryInput = useCallback((nextValue) => {
    setDraft({
      query,
      value: typeof nextValue === "function" ? nextValue(queryInput) : nextValue,
    });
  }, [query, queryInput]);

  useEffect(() => {
    if (queryInput === query) return undefined;
    const timer = setTimeout(() => {
      onNavigate(buildListUrl(path, search, { q: queryInput }), { replace: true });
    }, delay);
    return () => clearTimeout(timer);
  }, [delay, onNavigate, path, query, queryInput, search]);

  return [queryInput, setQueryInput];
}
