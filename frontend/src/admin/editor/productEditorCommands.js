export const PRODUCT_EDITOR_COMMANDS = Object.freeze([
  { id: "workspace:asset", workspace: "asset", labelKey: "commandPalette.workspaces.product", descriptionKey: "commandPalette.descriptions.product" },
  { id: "workspace:settings", workspace: "settings", labelKey: "commandPalette.workspaces.appearance", descriptionKey: "commandPalette.descriptions.appearance" },
  { id: "workspace:gallery", workspace: "gallery", labelKey: "commandPalette.workspaces.media", descriptionKey: "commandPalette.descriptions.media" },
  { id: "workspace:variants", workspace: "variants", labelKey: "commandPalette.workspaces.variants", descriptionKey: "commandPalette.descriptions.variants", shortcutKey: "V", shortcutLabelKey: "shortcuts.variantsMode" },
  { id: "workspace:hotspot", workspace: "hotspot", labelKey: "commandPalette.workspaces.annotations", descriptionKey: "commandPalette.descriptions.annotations", shortcutKey: "H", shortcutLabelKey: "shortcuts.hotspotMode" },
  { id: "workspace:intro", workspace: "intro", labelKey: "commandPalette.workspaces.presentation", descriptionKey: "commandPalette.descriptions.presentation" },
  { id: "workspace:preview", workspace: "preview", labelKey: "commandPalette.workspaces.preview", descriptionKey: "commandPalette.descriptions.preview", shortcutKey: "P", shortcutLabelKey: "shortcuts.openPreview" },
  { id: "publish", inspectorTab: "publish", labelKey: "commandPalette.openPublish", descriptionKey: "commandPalette.descriptions.publish" },
  { id: "save", shortcutKey: "Ctrl/Cmd+S", shortcutLabelKey: "shortcuts.save", labelKey: "commandPalette.save", descriptionKey: "commandPalette.descriptions.save" },
  { id: "undo", shortcutKey: "Ctrl/Cmd+Z", shortcutLabelKey: "shortcuts.undo", labelKey: "commandPalette.undo", descriptionKey: "commandPalette.descriptions.undo" },
  { id: "redo", shortcutKey: "Ctrl/Cmd+Shift+Z", shortcutLabelKey: "shortcuts.redo", labelKey: "commandPalette.redo", descriptionKey: "commandPalette.descriptions.redo" },
  { id: "focus", labelKey: "commandPalette.focusCanvas", descriptionKey: "commandPalette.descriptions.focus" },
  { id: "cancel-tool", shortcutKey: "Escape", shortcutLabelKey: "shortcuts.cancelTool" },
]);

function isTypingTarget(target) {
  const tag = target?.tagName?.toLowerCase?.();
  return tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable === true;
}

export function resolveProductEditorCommandShortcut(eventLike, { hasActiveTool = false } = {}) {
  if (!eventLike || isTypingTarget(eventLike.target)) return null;

  const key = String(eventLike.key ?? "").toLowerCase();
  const primaryModifier = Boolean(eventLike.ctrlKey || eventLike.metaKey);
  if (primaryModifier && !eventLike.altKey) {
    if (key === "s") return "save";
    if (key === "z") return eventLike.shiftKey ? "redo" : "undo";
    if (key === "y" && !eventLike.shiftKey) return "redo";
    return null;
  }
  if (eventLike.ctrlKey || eventLike.metaKey || eventLike.altKey) return null;

  if (key === "h") return "workspace:hotspot";
  if (key === "p") return "workspace:preview";
  if (key === "v") return "workspace:variants";
  if (key === "escape" && hasActiveTool) return "cancel-tool";
  return null;
}

export function createProductEditorCommandItems(t, actions) {
  return PRODUCT_EDITOR_COMMANDS
    .filter((command) => command.labelKey)
    .map((command) => ({
      ...command,
      label: command.workspace
        ? t("commandPalette.openWorkspace", { workspace: t(command.labelKey) })
        : t(command.labelKey),
      description: command.descriptionKey ? t(command.descriptionKey) : null,
      shortcut: command.shortcutKey ?? null,
      group: command.workspace ? "workspace" : "actions",
      run: () => actions.execute(command.id),
    }));
}

export function getProductEditorShortcutHelp(t) {
  return PRODUCT_EDITOR_COMMANDS
    .filter((command) => command.shortcutKey && command.shortcutLabelKey)
    .map((command) => ({ key: command.shortcutKey, desc: t(command.shortcutLabelKey) }));
}
