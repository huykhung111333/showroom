// Pure URL <-> filter-state helpers shared by the URL-driven admin list pages
// (Organizations, Users, Publish Reviews — mirrors Products/Audit's existing
// architecture). Kept in a plain .js module so it's unit-testable without a
// JSX transform — see tests/adminListUrlParams.test.js.

export function parseListParams(search, { statusDefault = "" } = {}) {
  const params = new URLSearchParams(search);
  const offsetRaw = Number(params.get("offset") ?? 0);
  return {
    status: params.get("status") ?? statusDefault,
    q: params.get("q") ?? "",
    sort: params.get("sort") ?? "",
    order: params.get("order") === "desc" ? "desc" : "asc",
    targetType: params.get("targetType") ?? "",
    // Showrooms-only filter; harmless unused field for other resources
    // (same pattern as targetType, which is publish-reviews/audit-only).
    spaceType: params.get("spaceType") ?? "",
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
  if (!("offset" in updates)) next.delete("offset");
  const qs = next.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
