export function filterItems(items, { searchFields, filterField = null, query = "", filter = "ALL" }) {
  let result = items;
  if (filter !== "ALL" && filterField) {
    result = result.filter((item) => item[filterField] === filter);
  }
  if (query.trim()) {
    const normalizedQuery = query.trim().toLowerCase();
    result = result.filter((item) =>
      searchFields.some((field) => String(item[field] ?? "").toLowerCase().includes(normalizedQuery)),
    );
  }
  return result;
}

export function applyListControls(
  items,
  {
    query = "",
    searchFields = [],
    filters = {},
    filterDefs = {},
    sort = { key: null, direction: "asc" },
  } = {},
) {
  let result = filterItems(items, { searchFields, query });

  for (const [key, value] of Object.entries(filters ?? {})) {
    const def = filterDefs[key];
    if (!def) continue;
    const normalized = typeof value === "string" ? value.trim() : value;
    if (normalized == null || normalized === "" || normalized === "ALL") continue;
    result = result.filter((item) => def.filter(item, normalized));
  }

  if (!sort?.key) return result;

  const sortDef = filterDefs[sort.key];
  if (!sortDef?.sortValue) return result;
  const direction = sort.direction === "desc" ? -1 : 1;

  return [...result].sort((left, right) => {
    const leftValue = sortDef.sortValue(left);
    const rightValue = sortDef.sortValue(right);
    if (leftValue == null && rightValue == null) return 0;
    if (leftValue == null) return 1;
    if (rightValue == null) return -1;
    if (typeof leftValue === "number" && typeof rightValue === "number") {
      return (leftValue - rightValue) * direction;
    }
    return String(leftValue).localeCompare(String(rightValue), undefined, {
      numeric: true,
      sensitivity: "base",
    }) * direction;
  });
}

export function paginateItems(items, pageSize, page) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const clampedPage = Math.min(page, pageCount - 1);
  const pageItems = items.slice(clampedPage * pageSize, (clampedPage + 1) * pageSize);
  return { page: clampedPage, pageCount, pageItems };
}
