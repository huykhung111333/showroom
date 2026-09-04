import { useCallback } from "react";
import { CANVAS_TOOLS, TRANSFORM_TOOL_MODES } from "../../showroom-v2/editorInteraction";
import { mergeSceneMetrics } from "../../showroom-v2/sceneMetrics";
import { commandToCanvasTool } from "./editorCommands";
import { clampWidth } from "./editorLayoutState";
import { useShowroomEditorStore } from "../../stores/useShowroomEditorStore";

/** Coordinates keyboard commands and non-persisted workspace controls. */
export function useShowroomWorkspaceCommands({
  activeCanvasTool,
  cancelWaypointPreviewRef,
  clearEditorSelection,
  copyPlacements,
  duplicatePlacements,
  focusLightById,
  focusPlacementById,
  focusWaypoint,
  pastePlacements,
  placingLightOnSurface,
  placingWaypoint,
  redo,
  removePlacements,
  saveDraft,
  selectedLight,
  selectedPlacementId,
  selectedWaypoint,
  setCanvasTool,
  setEditorLayout,
  setLeftPanelTab,
  setPlacingWaypoint,
  setSceneMetrics,
  stopLightPlacement,
  undo,
}) {
  const handleBrowseAssets = useCallback(() => {
    cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("assets");
  }, [cancelWaypointPreviewRef, setLeftPanelTab]);

  const toggleEditorPanel = useCallback((side) => {
    const key = side === "left" ? "leftCollapsed" : "rightCollapsed";
    setEditorLayout((current) => ({ ...current, [key]: !current[key] }));
  }, [setEditorLayout]);

  const resizeEditorPanel = useCallback((side, delta) => {
    const key = side === "left" ? "leftWidth" : "rightWidth";
    setEditorLayout((current) => ({ ...current, [key]: clampWidth(current[key] + delta, current[key]) }));
  }, [setEditorLayout]);

  const handleSceneMetrics = useCallback((metrics) => {
    setSceneMetrics((current) => mergeSceneMetrics(current, metrics));
  }, [setSceneMetrics]);

  const focusSelectedCanvasItem = useCallback(() => {
    if (selectedLight) {
      focusLightById(selectedLight.id);
      return;
    }
    if (selectedWaypoint) {
      focusWaypoint(selectedWaypoint.id);
      return;
    }
    if (selectedPlacementId) focusPlacementById(selectedPlacementId);
  }, [focusLightById, focusPlacementById, focusWaypoint, selectedLight, selectedPlacementId, selectedWaypoint]);

  const executeEditorCommand = useCallback((commandId) => {
    const currentEditorState = useShowroomEditorStore.getState();
    const currentSelectedPlacementIds = currentEditorState.selectedPlacementIds;
    const currentSelectedPlacement = currentEditorState.draftConfig.placements?.find(
      (placement) => placement.id === currentEditorState.selectedPlacementId,
    );
    const tool = commandToCanvasTool(commandId);
    if (tool) {
      if (TRANSFORM_TOOL_MODES[tool] && !currentSelectedPlacement) return false;
      setCanvasTool(tool);
      return true;
    }
    if (commandId === "save") {
      void saveDraft();
      return true;
    }
    if (commandId === "undo") {
      undo();
      return true;
    }
    if (commandId === "redo") {
      redo();
      return true;
    }
    if (commandId === "focus") {
      focusSelectedCanvasItem();
      return true;
    }
    if (commandId === "delete-selected") {
      if (!currentSelectedPlacement) return false;
      removePlacements(currentSelectedPlacementIds);
      return true;
    }
    if (commandId === "duplicate-selected") {
      if (currentSelectedPlacementIds.length === 0) return false;
      duplicatePlacements(currentSelectedPlacementIds);
      return true;
    }
    if (commandId === "copy-selected") {
      if (currentSelectedPlacementIds.length === 0) return false;
      copyPlacements(currentSelectedPlacementIds);
      return true;
    }
    if (commandId === "paste") {
      if (useShowroomEditorStore.getState().placementClipboard.length === 0) return false;
      pastePlacements();
      return true;
    }
    if (commandId === "escape") {
      if (placingLightOnSurface) stopLightPlacement();
      else if (placingWaypoint) setPlacingWaypoint(false);
      else if (activeCanvasTool === CANVAS_TOOLS.CAMERA) setCanvasTool(CANVAS_TOOLS.SELECT);
      else clearEditorSelection();
      return true;
    }
    return false;
  }, [activeCanvasTool, clearEditorSelection, copyPlacements, duplicatePlacements, focusSelectedCanvasItem, pastePlacements, placingLightOnSurface, placingWaypoint, redo, removePlacements, saveDraft, setCanvasTool, setPlacingWaypoint, stopLightPlacement, undo]);

  return { executeEditorCommand, handleBrowseAssets, handleSceneMetrics, resizeEditorPanel, toggleEditorPanel };
}
