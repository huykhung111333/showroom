export const DEFAULT_PRODUCT_VIEW_MODE = "orbit";

export const PRODUCT_VIEW_MODE_IDS = Object.freeze([
  DEFAULT_PRODUCT_VIEW_MODE,
  "showcase",
  "experience",
]);

export function isProductViewMode(value) {
  return typeof value === "string" && PRODUCT_VIEW_MODE_IDS.includes(value);
}

export function normalizeProductViewMode(value) {
  return isProductViewMode(value) ? value : DEFAULT_PRODUCT_VIEW_MODE;
}
