import { useMemo } from "react";
import { getMovementBounds } from "../../showroom-v2/roomGeometry";
import {
  CANVAS_TOOLS,
  TRANSFORM_TOOL_MODES,
} from "../../showroom-v2/editorInteraction";
import {
  createDefaultEditorDisplay,
  normalizeEditorDisplay,
  visibleEditorPlacements,
} from "../../showroom-v2/scenePerformance";
import { normalizeCeilingLights } from "../../showroom-v2/ceilingLights";
import { normalizeLocalLights } from "../../showroom-v2/localLights";
import {
  LEGACY_LIGHTING_PROFILE,
  normalizeLightingProfile,
  resolveShowroomLightingRuntime,
} from "../../showroom-v2/showroomLightingRuntime";
import { analyzeWaypointGraph, normalizeNavigationConfig } from "../../showroom-v2/waypointNavigation";

/** Derived, non-persisted scene presentation state for the authoring workspace. */
export function useShowroomSceneWorkspaceState({
  config,
  distributionPreview,
  editorDisplay,
  environments,
  hoveredPlacementId,
  lightingPreview,
  modifierState,
  placingLightOnSurface,
  placingWaypoint,
  requestedCanvasTool,
  selectedLightId,
  selectedLightKind,
  selectedPlacementId,
  selectedWaypointId,
  showroomId,
  t,
  viewportOptions,
}) {
  const placements = useMemo(() => config.placements ?? [], [config.placements]);
  const canvasPlacements = useMemo(
    () => visibleEditorPlacements(placements, { isolateSelected: viewportOptions.isolateSelected, selectedPlacementId }),
    [placements, selectedPlacementId, viewportOptions.isolateSelected],
  );
  const selectedPlacement = useMemo(
    () => placements.find((placement) => placement.id === selectedPlacementId) ?? null,
    [placements, selectedPlacementId],
  );
  const display = useMemo(() => normalizeEditorDisplay(editorDisplay ?? createDefaultEditorDisplay()), [editorDisplay]);
  const readyEnvironments = useMemo(
    () => environments.filter((environment) => environment.status === "PUBLIC" && environment.hdrReady === true && environment.hdrPublicUrl),
    [environments],
  );
  const selectedEnvironment = useMemo(
    () => readyEnvironments.find((environment) => environment.id === config.environmentConfig?.id) ?? null,
    [config.environmentConfig?.id, readyEnvironments],
  );
  const navigation = useMemo(() => normalizeNavigationConfig(config.roomConfig?.navigation), [config.roomConfig?.navigation]);
  const waypointMovementBounds = useMemo(
    () => getMovementBounds(config.spaceType, config.roomConfig, true),
    [config.roomConfig, config.spaceType],
  );
  const navigationAnalysis = useMemo(
    () => analyzeWaypointGraph(navigation, waypointMovementBounds),
    [navigation, waypointMovementBounds],
  );
  const selectedWaypoint = useMemo(
    () => navigation.waypoints.find((waypoint) => waypoint.id === selectedWaypointId) ?? null,
    [navigation.waypoints, selectedWaypointId],
  );
  const ceilingLights = useMemo(() => normalizeCeilingLights(config.lightingConfig?.ceilingLights), [config.lightingConfig?.ceilingLights]);
  const localLights = useMemo(() => normalizeLocalLights(config.lightingConfig?.localLights), [config.lightingConfig?.localLights]);
  const isLegacyLighting = normalizeLightingProfile(config.lightingConfig?.renderProfile) === LEGACY_LIGHTING_PROFILE;
  const previewModernLighting = isLegacyLighting && lightingPreview.showroomId === showroomId && Boolean(lightingPreview.config);
  const previewDistributionLights = distributionPreview.showroomId === showroomId && Array.isArray(distributionPreview.lights)
    ? distributionPreview.lights
    : null;
  const renderedLightingConfig = useMemo(() => {
    const profileConfig = previewModernLighting ? lightingPreview.config : config.lightingConfig;
    return previewDistributionLights ? { ...profileConfig, ceilingLights: previewDistributionLights } : profileConfig;
  }, [config.lightingConfig, lightingPreview.config, previewDistributionLights, previewModernLighting]);
  const lightingRuntime = useMemo(() => resolveShowroomLightingRuntime(renderedLightingConfig), [renderedLightingConfig]);
  const selectedLight = useMemo(() => {
    const lights = selectedLightKind === "local" ? localLights : ceilingLights;
    return lights.find((light) => light.id === selectedLightId) ?? null;
  }, [ceilingLights, localLights, selectedLightId, selectedLightKind]);
  const activeCanvasTool = !selectedPlacement && TRANSFORM_TOOL_MODES[requestedCanvasTool] ? CANVAS_TOOLS.SELECT : requestedCanvasTool;
  const activeTransformMode = TRANSFORM_TOOL_MODES[activeCanvasTool] ?? null;
  const cameraNavigationActive = activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.rightMouse;
  const canvasHint = useMemo(() => {
    if (placingLightOnSurface) return t("canvasHints.placingLight");
    if (placingWaypoint) return t("canvasHints.placingWaypoint");
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA) return t("canvasHints.cameraTool");
    if (selectedLight) return t("canvasHints.selectedLight");
    if (selectedWaypoint) return t("canvasHints.selectedWaypoint");
    if (selectedPlacement) return selectedPlacement.editorLocked ? t("canvasHints.lockedPlacementSelected") : t("canvasHints.selectedPlacement");
    return t("canvasHints.defaultHint");
  }, [activeCanvasTool, placingLightOnSurface, placingWaypoint, selectedLight, selectedPlacement, selectedWaypoint, t]);
  const viewportInteractionClass = [
    activeCanvasTool === CANVAS_TOOLS.CAMERA ? "is-camera-tool" : "",
    placingWaypoint ? "is-placing-waypoint" : "",
    placingLightOnSurface ? "is-placing-light" : "",
    modifierState.altKey ? "is-orbit-modifier" : "",
    modifierState.spaceKey ? "is-pan-modifier" : "",
    modifierState.dragging ? "is-dragging-camera" : "",
    hoveredPlacementId && activeCanvasTool !== CANVAS_TOOLS.CAMERA ? "is-hovering-placement" : "",
  ].filter(Boolean).join(" ");
  const sceneConfig = useMemo(() => ({
    ...config,
    lightingConfig: renderedLightingConfig,
    environmentConfig: {
      ...(config.environmentConfig ?? {}),
      hdrUrl: selectedEnvironment?.hdrUrl ?? config.environmentConfig?.hdrUrl ?? null,
      hdrPublicUrl: selectedEnvironment?.hdrPublicUrl ?? null,
      hdrReady: Boolean(selectedEnvironment),
      name: selectedEnvironment?.name ?? config.environmentConfig?.name ?? null,
    },
  }), [config, renderedLightingConfig, selectedEnvironment]);

  return {
    activeCanvasTool,
    activeTransformMode,
    cameraNavigationActive,
    canvasHint,
    canvasPlacements,
    ceilingLights,
    display,
    isLegacyLighting,
    lightingRuntime,
    localLights,
    navigation,
    navigationAnalysis,
    placements,
    previewDistributionLights,
    previewModernLighting,
    readyEnvironments,
    renderedLightingConfig,
    sceneConfig,
    selectedLight,
    selectedPlacement,
    selectedWaypoint,
    viewportInteractionClass,
    waypointMovementBounds,
  };
}
