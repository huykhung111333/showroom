import { CANVAS_TOOLS, isTypingTarget, resolveCanvasShortcut } from "../../showroom-v2/editorInteraction.js";

// The command identifiers are deliberately UI-neutral: toolbar buttons,
// keyboard handling, and the shortcut help all refer to this one registry.
export const EDITOR_COMMANDS = Object.freeze([
  { id: "save", shortcut: "Ctrl / Cmd + S", labelKey: "shell.save" },
  { id: "undo", shortcut: "Ctrl / Cmd + Z", labelKey: "canvasToolbar.undo" },
  { id: "redo", shortcut: "Ctrl / Cmd + Shift + Z / Y", labelKey: "canvasToolbar.redo" },
  { id: "duplicate-selected", shortcut: "Ctrl / Cmd + D", labelKey: "scenePanel.duplicate" },
  { id: "copy-selected", shortcut: "Ctrl / Cmd + C", labelKey: "scenePanel.copy" },
  { id: "paste", shortcut: "Ctrl / Cmd + V", labelKey: "scenePanel.paste" },
  { id: "delete-selected", shortcut: "Delete / Backspace", labelKey: "scenePanel.remove" },
  { id: "focus", shortcut: "F", labelKey: "canvasToolbar.focusSelected" },
  { id: "tool:select", shortcut: "V", labelKey: "canvasToolbar.selectTool" },
  { id: "tool:move", shortcut: "W", labelKey: "canvasToolbar.moveTool" },
  { id: "tool:rotate", shortcut: "E", labelKey: "canvasToolbar.rotateTool" },
  { id: "tool:scale", shortcut: "R", labelKey: "canvasToolbar.scaleTool" },
  { id: "tool:camera", shortcut: "C", labelKey: "canvasToolbar.cameraTool" },
  { id: "escape", shortcut: "Esc", labelKey: "canvasToolbar.shortcutCEscAction" },
]);

export function resolveEditorCommandShortcut(eventLike, context = {}) {
  // A modal owns keyboard focus and is already responsible for Escape/focus
  // handling. Letting document-level authoring shortcuts through would mutate
  // the scene behind a confirmation or media dialog.
  if (context.modalOpen) return null;
  if (!eventLike || isTypingTarget(eventLike.target)) return null;
  const key = String(eventLike.key || "").toLowerCase();
  const hasPrimaryModifier = Boolean(eventLike.ctrlKey || eventLike.metaKey);

  if (hasPrimaryModifier && !eventLike.altKey) {
    if (key === "s") return "save";
    if (key === "z") return eventLike.shiftKey ? "redo" : "undo";
    if (key === "y" && !eventLike.shiftKey) return "redo";
    if (key === "d" && context.canCopySelection) return "duplicate-selected";
    if (key === "c" && context.canCopySelection) return "copy-selected";
    if (key === "v" && context.canPaste) return "paste";
    return null;
  }
  if (eventLike.ctrlKey || eventLike.metaKey || eventLike.altKey) return null;

  if ((key === "delete" || key === "backspace") && context.canDeleteSelection) return "delete-selected";

  const canvasShortcut = resolveCanvasShortcut(eventLike, context);
  if (!canvasShortcut) return null;
  if (canvasShortcut.action === "camera-key") return "camera-key";
  if (canvasShortcut.action === "tool") return `tool:${canvasShortcut.tool}`;
  return canvasShortcut.action;
}

export function commandToCanvasTool(commandId) {
  const tool = String(commandId ?? "").replace(/^tool:/, "");
  return Object.values(CANVAS_TOOLS).includes(tool) ? tool : null;
}
