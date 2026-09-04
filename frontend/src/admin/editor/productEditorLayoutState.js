export const DEFAULT_PRODUCT_EDITOR_LAYOUT = Object.freeze({
  leftCollapsed: false,
  leftWidth: 300,
  rightCollapsed: false,
  rightWidth: 280,
});

export const PRODUCT_EDITOR_LAYOUT_STORAGE_KEY = "product-editor-layout";

export function normalizeProductEditorLayout(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    leftCollapsed: Boolean(source.leftCollapsed),
    leftWidth: clampProductEditorPanelWidth(source.leftWidth, DEFAULT_PRODUCT_EDITOR_LAYOUT.leftWidth),
    rightCollapsed: Boolean(source.rightCollapsed),
    rightWidth: clampProductEditorPanelWidth(source.rightWidth, DEFAULT_PRODUCT_EDITOR_LAYOUT.rightWidth),
  };
}

export function clampProductEditorPanelWidth(value, fallback) {
  const width = Number(value);
  return Number.isFinite(width) ? Math.max(220, Math.min(440, Math.round(width))) : fallback;
}
