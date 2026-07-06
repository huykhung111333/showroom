function normalizeQuery(query) {
  return (query ?? "").trim().toLowerCase();
}

function includesQuery(text, normalizedQuery) {
  return (text ?? "").toLowerCase().includes(normalizedQuery);
}

export function matchesProductQuery(product, query) {
  const normalizedQuery = normalizeQuery(query);
  if (!normalizedQuery) return true;
  return includesQuery(product?.name, normalizedQuery) || includesQuery(product?.description, normalizedQuery);
}

export function matchesShowroomQuery(showroom, query) {
  const normalizedQuery = normalizeQuery(query);
  if (!normalizedQuery) return true;
  return includesQuery(showroom?.name, normalizedQuery) || includesQuery(showroom?.description, normalizedQuery);
}

export function matchesSpaceType(showroom, spaceType) {
  if (!spaceType) return true;
  return showroom?.spaceType === spaceType;
}
