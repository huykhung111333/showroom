export const DEFAULT_EDITOR_LAYOUT = Object.freeze({ leftCollapsed: false, leftWidth: 280, rightCollapsed: false, rightWidth: 320 });
export const EDITOR_LAYOUT_STORAGE_KEY = "showroom-editor-layout";

export function normalizeEditorLayout(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    leftCollapsed: Boolean(source.leftCollapsed),
    leftWidth: clampWidth(source.leftWidth, DEFAULT_EDITOR_LAYOUT.leftWidth),
    rightCollapsed: Boolean(source.rightCollapsed),
    rightWidth: clampWidth(source.rightWidth, DEFAULT_EDITOR_LAYOUT.rightWidth),
  };
}

export function clampWidth(value, fallback) {
  const width = Number(value);
  return Number.isFinite(width) ? Math.max(220, Math.min(480, Math.round(width))) : fallback;
}
