import { useCallback, useEffect } from "react";
import { resolveReadinessIssueTarget } from "./publishReadiness";

/** Routes review/readiness issues to their authoring context without persisting UI context. */
export function useShowroomReadinessController({
  cancelWaypointPreview,
  checklistConfig,
  clearEditorSelection,
  handleSelectLight,
  handleSelectPlacement,
  handleSelectWaypoint,
  setLeftPanelTab,
  setSelectedLightId,
  setSelectedLightKind,
  setSelectedLightObject,
  waypointPreviewId,
}) {
  const handleLeftPanelTabChange = useCallback((tab) => {
    if (tab === "waypoints") {
      setSelectedLightId(null);
      setSelectedLightKind(null);
      setSelectedLightObject(null);
    }
    if (tab !== "waypoints" && waypointPreviewId) cancelWaypointPreview(false);
    setLeftPanelTab(tab);
  }, [cancelWaypointPreview, setLeftPanelTab, setSelectedLightId, setSelectedLightKind, setSelectedLightObject, waypointPreviewId]);

  const openPublishReadiness = useCallback(() => {
    clearEditorSelection();
    handleLeftPanelTabChange("scene");
    window.requestAnimationFrame(() => {
      document.getElementById("showroom-publish-readiness")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }, [clearEditorSelection, handleLeftPanelTabChange]);

  const focusReadinessIssue = useCallback((issue) => {
    const target = resolveReadinessIssueTarget(issue, checklistConfig);
    if (target.type === "placement" && target.id) {
      handleLeftPanelTabChange("scene");
      handleSelectPlacement(target.id);
      return;
    }
    if (target.type === "waypoint" && target.id) {
      handleLeftPanelTabChange("waypoints");
      handleSelectWaypoint(target.id);
      return;
    }
    if (target.type === "ceiling_light" && target.id) {
      handleLeftPanelTabChange("lighting");
      handleSelectLight(target.id, "ceiling");
      return;
    }
    if (target.type === "local_light" && target.id) {
      handleLeftPanelTabChange("lighting");
      handleSelectLight(target.id, "local");
      return;
    }
    clearEditorSelection();
    handleLeftPanelTabChange(target.type === "media" ? "media" : target.type === "lighting" ? "lighting" : target.type === "waypoints" ? "waypoints" : "scene");
    if (target.type === "showroom") openPublishReadiness();
  }, [checklistConfig, clearEditorSelection, handleLeftPanelTabChange, handleSelectLight, handleSelectPlacement, handleSelectWaypoint, openPublishReadiness]);

  useEffect(() => {
    if (!waypointPreviewId) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      cancelWaypointPreview();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelWaypointPreview, waypointPreviewId]);

  return { focusReadinessIssue, handleLeftPanelTabChange, openPublishReadiness };
}
