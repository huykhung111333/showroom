export const CATALOG_PAGE_SIZE = 12;
// Safety cap on the cold-load/URL-jump reconstruction path in useCatalogPages
// (a sequential walk over batches 0..page-1). Normal "Load more" clicks only
// ever fetch one batch regardless of this cap.
export const MAX_CATALOG_PAGE = 50;
export const PRODUCT_SORTS = new Set(["newest", "name-asc", "name-desc"]);
export const SHOWROOM_SORTS = new Set([...PRODUCT_SORTS, "placements-desc"]);
export const CATALOG_VIEWS = new Set(["grid", "list"]);
// Mirrors the backend's CURSOR_CAPABLE_SORTS (publicCatalogQuery.js):
// `placements-desc` orders by a relation-count aggregate that the API can't
// express as a keyset WHERE, so it keeps offset-based paging.
export const CURSOR_CAPABLE_SORTS = new Set(["newest", "name-asc", "name-desc"]);

export function readCatalogState(searchParams, { showroom = false } = {}) {
  const allowedSorts = showroom ? SHOWROOM_SORTS : PRODUCT_SORTS;
  const sort = allowedSorts.has(searchParams.get("sort")) ? searchParams.get("sort") : "newest";
  const view = CATALOG_VIEWS.has(searchParams.get("view")) ? searchParams.get("view") : "grid";
  const page = clampPage(searchParams.get("page"));
  return {
    q: searchParams.get("q")?.trim() ?? "",
    sort,
    view,
    page,
    ...(showroom ? { type: searchParams.get("type") ?? "" } : {}),
  };
}

export function updateCatalogParams(previous, changes, { resetPage = true } = {}) {
  const next = new URLSearchParams(previous);
  for (const [key, value] of Object.entries(changes)) {
    const isDefault =
      (key === "sort" && value === "newest") ||
      (key === "view" && value === "grid") ||
      (key === "page" && value === 1);
    if (!value || isDefault) next.delete(key);
    else next.set(key, String(value));
  }
  if (resetPage && !("page" in changes)) next.delete("page");
  next.delete("preview");
  return next;
}

// One of `cursor` or `offsetIndex` selects the pagination mode for this
// batch: pass `cursor` (the `nextCursor` from the previous batch's response)
// once one is available, and `offsetIndex` (the 0-based batch number) for
// the first batch or a sort with no keyset support (see
// CURSOR_CAPABLE_SORTS).
export function buildCatalogApiQuery(state, { cursor = null, offsetIndex = 0 } = {}) {
  const query = new URLSearchParams({ limit: String(CATALOG_PAGE_SIZE) });
  if (cursor) {
    query.set("cursor", cursor);
  } else {
    query.set("offset", String(offsetIndex * CATALOG_PAGE_SIZE));
  }
  if (state.q) query.set("q", state.q);
  if (state.sort !== "newest") query.set("sort", state.sort);
  if (state.type) query.set("type", state.type);
  return query;
}

export function mergeCatalogItems(...batches) {
  const seenIds = new Set();
  return batches.flat().filter((item) => {
    if (seenIds.has(item.id)) return false;
    seenIds.add(item.id);
    return true;
  });
}

function clampPage(value) {
  const page = Number.parseInt(value ?? "1", 10);
  return Number.isInteger(page) && page > 0 ? Math.min(page, MAX_CATALOG_PAGE) : 1;
}
