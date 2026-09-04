import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EDITOR_WORKSPACE_CONTEXTS,
  SHOWROOM_LOOK_SECTIONS,
  canNavigateEditorPanel,
  getDefaultPanelForWorkspaceContext,
  getWorkspaceContextForPanel,
  getWorkspaceContextForSelection,
} from "../src/admin/showroom-editor/editorWorkspaceContext.js";

describe("showroom editor workspace contexts", () => {
  it("groups legacy panel destinations by the operator task they support", () => {
    assert.equal(getWorkspaceContextForPanel("scene"), EDITOR_WORKSPACE_CONTEXTS.SCENE);
    assert.equal(getWorkspaceContextForPanel("assets"), EDITOR_WORKSPACE_CONTEXTS.SCENE);
    assert.equal(getWorkspaceContextForPanel("media"), EDITOR_WORKSPACE_CONTEXTS.SCENE);
    assert.equal(getWorkspaceContextForPanel("lighting"), EDITOR_WORKSPACE_CONTEXTS.LOOK);
    assert.equal(getWorkspaceContextForPanel("waypoints"), EDITOR_WORKSPACE_CONTEXTS.VISITOR);
    assert.equal(getWorkspaceContextForPanel("unknown"), EDITOR_WORKSPACE_CONTEXTS.SCENE);
  });

  it("keeps navigation deterministic when a selection changes inspector context", () => {
    assert.equal(getWorkspaceContextForSelection({ kind: "placement" }), EDITOR_WORKSPACE_CONTEXTS.SCENE);
    assert.equal(getWorkspaceContextForSelection({ kind: "light" }), EDITOR_WORKSPACE_CONTEXTS.LOOK);
    assert.equal(getWorkspaceContextForSelection({ kind: "waypoint" }), EDITOR_WORKSPACE_CONTEXTS.VISITOR);
    assert.equal(getWorkspaceContextForSelection(null), null);
  });

  it("returns a stable legacy panel for each task context during migration", () => {
    assert.equal(getDefaultPanelForWorkspaceContext(EDITOR_WORKSPACE_CONTEXTS.SCENE), "scene");
    assert.equal(getDefaultPanelForWorkspaceContext(EDITOR_WORKSPACE_CONTEXTS.LOOK), "lighting");
    assert.equal(getDefaultPanelForWorkspaceContext(EDITOR_WORKSPACE_CONTEXTS.VISITOR), "waypoints");
  });

  it("keeps the Look workspace split into stable authoring sections", () => {
    assert.deepEqual(SHOWROOM_LOOK_SECTIONS, {
      SPACE: "space",
      ENVIRONMENT: "environment",
      LIGHTING: "lighting",
      POST_PROCESSING: "post_processing",
    });
  });

  it("keeps an active inline asset upload mounted until it is finished or cancelled", () => {
    assert.equal(canNavigateEditorPanel({ currentPanel: "assets", nextPanel: "scene", hasActiveUpload: true }), false);
    assert.equal(canNavigateEditorPanel({ currentPanel: "assets", nextPanel: "assets", hasActiveUpload: true }), true);
    assert.equal(canNavigateEditorPanel({ currentPanel: "assets", nextPanel: "scene", hasActiveUpload: false }), true);
  });
});
