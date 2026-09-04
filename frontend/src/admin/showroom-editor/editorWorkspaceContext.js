export const EDITOR_WORKSPACE_CONTEXTS = Object.freeze({
  SCENE: "scene",
  LOOK: "look",
  VISITOR: "visitor",
});

// Ephemeral UI navigation only. These values never enter the draft snapshot,
// so an operator can change the left-panel view without changing showroom data.
export const SHOWROOM_LOOK_SECTIONS = Object.freeze({
  SPACE: "space",
  ENVIRONMENT: "environment",
  LIGHTING: "lighting",
  POST_PROCESSING: "post_processing",
});

const PANEL_CONTEXT = Object.freeze({
  scene: EDITOR_WORKSPACE_CONTEXTS.SCENE,
  assets: EDITOR_WORKSPACE_CONTEXTS.SCENE,
  media: EDITOR_WORKSPACE_CONTEXTS.SCENE,
  lighting: EDITOR_WORKSPACE_CONTEXTS.LOOK,
  waypoints: EDITOR_WORKSPACE_CONTEXTS.VISITOR,
});

const DEFAULT_PANEL_BY_CONTEXT = Object.freeze({
  [EDITOR_WORKSPACE_CONTEXTS.SCENE]: "scene",
  [EDITOR_WORKSPACE_CONTEXTS.LOOK]: "lighting",
  [EDITOR_WORKSPACE_CONTEXTS.VISITOR]: "waypoints",
});

export function getWorkspaceContextForPanel(panel) {
  return PANEL_CONTEXT[panel] ?? EDITOR_WORKSPACE_CONTEXTS.SCENE;
}

export function getDefaultPanelForWorkspaceContext(context) {
  return DEFAULT_PANEL_BY_CONTEXT[context] ?? DEFAULT_PANEL_BY_CONTEXT[EDITOR_WORKSPACE_CONTEXTS.SCENE];
}

export function canNavigateEditorPanel({ currentPanel, nextPanel, hasActiveUpload }) {
  return !hasActiveUpload || currentPanel === nextPanel;
}

export function getWorkspaceContextForSelection(selection) {
  if (selection?.kind === "light") return EDITOR_WORKSPACE_CONTEXTS.LOOK;
  if (selection?.kind === "waypoint") return EDITOR_WORKSPACE_CONTEXTS.VISITOR;
  if (selection?.kind === "placement") return EDITOR_WORKSPACE_CONTEXTS.SCENE;
  return null;
}
