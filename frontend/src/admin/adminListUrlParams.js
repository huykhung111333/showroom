// Pure URL <-> filter-state helpers shared by the URL-driven admin list pages
// (Organizations, Users, Publish Reviews — mirrors Products/Audit's existing
// architecture). Kept in a plain .js module so it's unit-testable without a
// JSX transform — see tests/adminListUrlParams.test.js.

export const MAX_CATALOG_LIST_LIMIT = 100;

export function parseListParams(search, { statusDefault = "", pageSize = 20 } = {}) {
  const params = new URLSearchParams(search);
  const offsetRaw = Number(params.get("offset") ?? 0);
  const limitRaw = Number(params.get("limit") ?? pageSize);
  return {
    status: params.get("status") ?? statusDefault,
    q: params.get("q") ?? "",
    sort: params.get("sort") ?? "",
    order: params.get("order") === "desc" ? "desc" : "asc",
    targetType: params.get("targetType") ?? "",
    // Showrooms-only filter; harmless unused field for other resources
    // (same pattern as targetType, which is publish-reviews/audit-only).
    spaceType: params.get("spaceType") ?? "",
    // Products-only triage filter. Keep this URL-backed so the result set,
    // total and pagination always come from the server rather than one page.
    missingPreview: params.get("missingPreview") === "true",
    limit: parseCatalogLimit(limitRaw, pageSize),
    // Math.max(0, NaN) is NaN, not 0 — an unparsable offset (bad deep link,
    // stray query param) must fall back to the first page instead of poisoning
    // every downstream limit/offset calculation with NaN.
    offset: Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0,
  };
}

// Applies `updates` (e.g. { status: "ACTIVE" }) on top of the current search
// string and returns the next path. An empty/falsy update value deletes that
// key instead of writing it, so callers can clear a filter with "". Any
// update other than an explicit offset resets pagination to the first page,
// matching ProductListPage/AuditPage's existing convention.
export function buildListUrl(basePath, search, updates) {
  const next = new URLSearchParams(search);
  for (const [key, value] of Object.entries(updates)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  const preservesOffset = Object.keys(updates).every((key) => ["offset", "modal", "item", "view"].includes(key));
  if (!preservesOffset) next.delete("offset");
  const qs = next.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

// Canonical state shared by the four resource catalog screens. Resource-only
// filters intentionally stay in their own adapters so this is not a hidden
// config-driven page implementation.
export function parseCatalogListParams(search, { pageSize = 20, views = ["table"] } = {}) {
  const params = new URLSearchParams(search);
  const offset = parseNonNegativeInteger(params.get("offset"), 0);
  const limit = parseCatalogLimit(params.get("limit"), pageSize);
  const requestedView = params.get("view") ?? "table";
  return {
    q: params.get("q") ?? "",
    status: params.get("status") ?? "",
    sort: params.get("sort") ?? "",
    order: params.get("order") === "desc" ? "desc" : "asc",
    limit,
    offset,
    view: views.includes(requestedView) ? requestedView : "table",
    modal: params.get("modal") ?? "",
    item: params.get("item") ?? "",
  };
}

// The first render may receive a previous list URL. Callers replace it rather
// than pushing a history entry, preserving a clean Back stack while keeping old
// bookmarks usable during the one-time migration.
export function normalizeCatalogListSearch(search, { legacyDefaultState = false, legacyModalKey = "" } = {}) {
  const params = new URLSearchParams(search);
  let changed = false;
  if (legacyDefaultState && params.has("defaultState")) {
    const value = params.get("defaultState");
    if (value === "DEFAULT") params.set("isDefault", "true");
    if (value === "NON_DEFAULT") params.set("isDefault", "false");
    params.delete("defaultState");
    changed = true;
  }
  if (legacyModalKey && params.has(legacyModalKey) && !params.has("modal")) {
    const item = params.get(legacyModalKey);
    if (item) {
      params.set("modal", "edit");
      params.set("item", item);
    }
    params.delete(legacyModalKey);
    changed = true;
  }
  if (!changed) return search || "";
  const normalized = params.toString();
  return normalized ? `?${normalized}` : "";
}

function parseNonNegativeInteger(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : fallback;
}

function parsePositiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function parseCatalogLimit(value, fallback) {
  return Math.min(parsePositiveInteger(value, fallback), MAX_CATALOG_LIST_LIMIT);
}
