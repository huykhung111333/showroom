export const PRODUCT_EDITOR_NAVIGATION_GROUPS = Object.freeze([
  {
    id: "product",
    labelKey: "workspaceNavigation.groups.product",
    items: [
      { mode: "asset", labelKey: "workspaceNavigation.items.model", inspectorTab: "product" },
      { mode: "variants", labelKey: "workspaceNavigation.items.variants", inspectorTab: "selection" },
    ],
  },
  {
    id: "space",
    labelKey: "workspaceNavigation.groups.space",
    items: [
      { mode: "settings", labelKey: "workspaceNavigation.items.appearance", inspectorTab: "selection" },
      { mode: "view", labelKey: "workspaceNavigation.items.view", inspectorTab: "selection" },
    ],
  },
  {
    id: "content",
    labelKey: "workspaceNavigation.groups.content",
    items: [
      { mode: "gallery", labelKey: "workspaceNavigation.items.media", inspectorTab: "selection" },
      { mode: "hotspot", labelKey: "workspaceNavigation.items.hotspots", inspectorTab: "selection" },
      { mode: "intro", labelKey: "workspaceNavigation.items.intro", inspectorTab: "selection" },
    ],
  },
]);

export function getProductEditorNavigationItem(mode) {
  return PRODUCT_EDITOR_NAVIGATION_GROUPS
    .flatMap((group) => group.items)
    .find((item) => item.mode === mode) ?? null;
}
