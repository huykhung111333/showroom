const PRODUCT_QUERY_PARAM = "product";

function asUrl(value) {
  return new URL(value, globalThis.location?.origin ?? "https://showroom.invalid");
}

export function readProductPlacementId(value) {
  const placementId = asUrl(value).searchParams.get(PRODUCT_QUERY_PARAM)?.trim();
  return placementId || null;
}

export function updateProductPlacementUrl(value, placementId) {
  const url = asUrl(value);
  if (placementId) url.searchParams.set(PRODUCT_QUERY_PARAM, placementId);
  else url.searchParams.delete(PRODUCT_QUERY_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}
