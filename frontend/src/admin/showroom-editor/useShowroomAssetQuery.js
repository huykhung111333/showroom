import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadAdminAssetsPage } from "../adminApi.js";
import { mergeShowroomAssetPages, showroomAssetPageHasMore } from "./showroomAssetQueryState.js";

const PAGE_SIZE = 50;
const ASSET_KINDS = ["MODEL", "IMAGE"];

function createPageState() {
  return { items: [], total: 0, loading: false, error: null };
}

// Keeps model and image discovery independently bounded. Search is performed
// by the server; only deliberately scene-local filters (for example "already
// used") are applied by the caller after the authoritative result arrives.
export function useShowroomAssetQuery(adminApiKey, { enabled = true } = {}) {
  const [query, setQueryState] = useState("");
  const [pages, setPages] = useState({ MODEL: createPageState(), IMAGE: createPageState() });
  const controllersRef = useRef(new Map());
  const requestIdRef = useRef(new Map());

  const loadPage = useCallback(async (kind, { offset = 0, append = false } = {}) => {
    if (!enabled || !adminApiKey || !ASSET_KINDS.includes(kind)) return;
    controllersRef.current.get(kind)?.abort();
    const controller = new AbortController();
    const requestId = (requestIdRef.current.get(kind) ?? 0) + 1;
    controllersRef.current.set(kind, controller);
    requestIdRef.current.set(kind, requestId);
    setPages((current) => ({
      ...current,
      [kind]: {
        ...current[kind],
        ...(append ? {} : { items: [], total: 0 }),
        loading: true,
        error: null,
      },
    }));
    try {
      const page = await loadAdminAssetsPage(adminApiKey, {
        kind,
        status: "READY",
        q: query.trim() || undefined,
        excludePreviewOutputs: kind === "IMAGE",
        limit: PAGE_SIZE,
        offset,
        signal: controller.signal,
      });
      if (requestIdRef.current.get(kind) !== requestId) return;
      setPages((current) => ({
        ...current,
        [kind]: {
          items: append ? mergeShowroomAssetPages(current[kind].items, page.data ?? []) : page.data ?? [],
          total: Number(page.total ?? 0),
          loading: false,
          error: null,
        },
      }));
    } catch (error) {
      if (error?.name === "AbortError" || requestIdRef.current.get(kind) !== requestId) return;
      setPages((current) => ({
        ...current,
        [kind]: { ...current[kind], loading: false, error },
      }));
    }
  }, [adminApiKey, enabled, query]);

  useEffect(() => {
    if (!enabled || !adminApiKey) return undefined;
    // A brief debounce prevents one request per keystroke while cancellation
    // and request ids make rapid query A → B → A deterministic.
    const timer = window.setTimeout(() => {
      for (const kind of ASSET_KINDS) void loadPage(kind);
    }, query ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [adminApiKey, enabled, loadPage, query]);

  useEffect(() => () => {
    for (const controller of controllersRef.current.values()) controller.abort();
  }, []);

  const setQuery = useCallback((nextQuery) => {
    setQueryState(typeof nextQuery === "string" ? nextQuery : "");
  }, []);

  const loadMore = useCallback((kind) => {
    const page = pages[kind];
    if (!page || page.loading || page.items.length >= page.total) return;
    void loadPage(kind, { offset: page.items.length, append: true });
  }, [loadPage, pages]);

  const retry = useCallback((kind) => {
    if (kind && ASSET_KINDS.includes(kind)) {
      void loadPage(kind);
      return;
    }
    for (const nextKind of ASSET_KINDS) void loadPage(nextKind);
  }, [loadPage]);

  const upsert = useCallback((asset) => {
    if (!asset || !ASSET_KINDS.includes(asset.kind) || asset.status !== "READY") return;
    setPages((current) => ({
      ...current,
      [asset.kind]: {
        ...current[asset.kind],
        items: mergeShowroomAssetPages(current[asset.kind].items, [asset]),
        total: current[asset.kind].total + (current[asset.kind].items.some((item) => item.id === asset.id) ? 0 : 1),
      },
    }));
  }, []);

  return useMemo(() => ({
    query,
    setQuery,
    model: { ...pages.MODEL, canLoadMore: showroomAssetPageHasMore(pages.MODEL) },
    image: { ...pages.IMAGE, canLoadMore: showroomAssetPageHasMore(pages.IMAGE) },
    items: mergeShowroomAssetPages(pages.MODEL.items, pages.IMAGE.items),
    loadMore,
    retry,
    upsert,
  }), [loadMore, pages, query, retry, setQuery, upsert]);
}

export { PAGE_SIZE as SHOWROOM_ASSET_PAGE_SIZE };
