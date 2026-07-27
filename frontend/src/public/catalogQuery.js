export const CATALOG_PAGE_SIZE = 12;
// Safety cap on the cold-load/URL-jump reconstruction path in useCatalogPages
// (Promise.all over 0..page-1). Normal "Load more" clicks only ever fetch one
// batch regardless of this cap.
export const MAX_CATALOG_PAGE = 50;
export const PRODUCT_SORTS = new Set(["newest", "name-asc", "name-desc"]);
export const SHOWROOM_SORTS = new Set([...PRODUCT_SORTS, "placements-desc"]);
export const CATALOG_VIEWS = new Set(["grid", "list"]);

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

export function buildCatalogApiQuery(state, batchIndex) {
  const query = new URLSearchParams({
    limit: String(CATALOG_PAGE_SIZE),
    offset: String(batchIndex * CATALOG_PAGE_SIZE),
  });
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
