import { useMemo } from "react";
import { SHADOW_MAP_TYPE } from "../../canvas/sceneRenderDefaults";
import { getEyeHeight, getSpawnPoint } from "../../showroom-v2/roomGeometry";
import { classifySceneHealth } from "../../showroom-v2/scenePerformance";
import { placementModelKey } from "../showroomEditorHelpers";

/** Keeps Canvas structural props and status labels stable between scene edits. */
export function useShowroomSceneCanvasConfig({
  canvasPlacements,
  checklist,
  config,
  display,
  hoveredPlacementId,
  lightingRuntime,
  navigation,
  placements,
  quality,
  sceneMetrics,
  sceneConfig,
  selectedPlacementId,
  t,
  viewportOptions,
}) {
  const spawnPoint = useMemo(() => getSpawnPoint(config.roomConfig), [config.roomConfig]);
  const eyeHeight = getEyeHeight(config.roomConfig);
  const sceneHealth = useMemo(
    () => classifySceneHealth({
      drawCalls: sceneMetrics.drawCalls,
      placements: placements.filter((placement) => placement.visible !== false).length,
      textures: sceneMetrics.textures,
      triangles: sceneMetrics.triangles,
    }),
    [placements, sceneMetrics.drawCalls, sceneMetrics.textures, sceneMetrics.triangles],
  );
  const navigationStatusText = `${t("shell.navigationLabel")}: ${navigation.mode === "guided_waypoints" ? t("shell.guided") : t("waypoints.freeRoam")}`;
  const publishStatusText = `${t("shell.publishLabel")}: ${checklist?.valid && !checklist?.stale ? t("shell.ready") : t("shell.issues")}`;
  const sceneStatusText = `${t("shell.sceneLabel")}: ${sceneHealth.label}`;
  const canvasVersionKey = useMemo(
    () => JSON.stringify({
      hoveredPlacementId,
      placements: canvasPlacements.map((placement) => [
        placement.id,
        placement.visible,
        placement.position,
        placement.rotation,
        placement.scale,
        placement.editorLocked,
        placementModelKey(placement),
      ]),
      environmentConfig: sceneConfig.environmentConfig,
      exteriorConfig: sceneConfig.exteriorConfig,
      lightingConfig: config.lightingConfig,
      roomConfig: config.roomConfig,
      selectedPlacementId,
      spaceType: config.spaceType,
      editorDisplay: display,
      viewportOptions,
    }),
    [canvasPlacements, config.lightingConfig, config.roomConfig, config.spaceType, display, hoveredPlacementId, sceneConfig.environmentConfig, sceneConfig.exteriorConfig, selectedPlacementId, viewportOptions],
  );
  const canvasDpr = useMemo(() => [1, quality.dpr], [quality.dpr]);
  const canvasGl = useMemo(() => ({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    toneMappingExposure: lightingRuntime.exposure,
  }), [lightingRuntime.exposure]);
  const canvasShadows = useMemo(
    () => (lightingRuntime.shadowsEnabled && quality.shadowEnabled ? { type: SHADOW_MAP_TYPE } : false),
    [lightingRuntime.shadowsEnabled, quality.shadowEnabled],
  );
  const canvasCamera = useMemo(() => ({
    position: config.startCamera?.position ?? [5, 4, 7],
    fov: config.startCamera?.fov ?? 50,
  }), [config.startCamera?.fov, config.startCamera?.position]);

  return {
    canvasCamera,
    canvasDpr,
    canvasGl,
    canvasShadows,
    canvasVersionKey,
    eyeHeight,
    navigationStatusText,
    publishStatusText,
    sceneHealth,
    sceneStatusText,
    spawnPoint,
  };
}
