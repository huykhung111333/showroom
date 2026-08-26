import { useCallback } from "react";
import { Vector3 } from "three";
import {
  CEILING_LIGHT_TYPES,
  MAX_CEILING_LIGHTS,
  MAX_SHADOW_SPOTLIGHTS,
  attachCeilingLightToCeiling,
  autoDistributeCeilingLights,
  ceilingHeightFromRoom,
  createCeilingLight,
  duplicateCeilingLight,
  normalizeCeilingLights,
  removeCeilingLight,
  targetFromBounds,
  updateCeilingLight,
} from "../../showroom-v2/ceilingLights";
import {
  LOCAL_LIGHT_TYPES,
  MAX_LOCAL_LIGHTS,
  createLocalLight,
  duplicateLocalLight,
  removeLocalLight,
  updateLocalLight,
} from "../../showroom-v2/localLights";
import { CANVAS_TOOLS } from "../../showroom-v2/editorInteraction";

/**
 * Coordinates light editing without owning persisted content or frame state.
 * The page remains the camera/selection owner; this hook only translates
 * light-panel and canvas intents into the existing store mutations.
 */
export function useShowroomLightingController({
  boundsByPlacementId,
  ceilingLights,
  clearEditorSelection,
  config,
  handleSelectLight,
  handleSelectLightNoFocus,
  invalidateCanvas,
  lightAimPlacementId,
  localLights,
  orbitRef,
  placingLightType,
  previewDistributionLights,
  selectedLightId,
  selectedLightKind,
  selectedLightObject,
  selectedPlacementId,
  setCanvasTool,
  setDistributionPreview,
  setLeftPanelTab,
  setPlacingLightOnSurface,
  setPlacingLightType,
  setSelectedLightId,
  setSelectedLightKind,
  setSelectedLightObject,
  showroomId,
  t,
  toast,
  updateLightingConfig,
}) {
  const handleStartPlaceLightOnSurface = useCallback((type) => {
    setPlacingLightType(type === CEILING_LIGHT_TYPES.SPOT ? CEILING_LIGHT_TYPES.SPOT : CEILING_LIGHT_TYPES.PANEL);
    setPlacingLightOnSurface(true);
    setCanvasTool(CANVAS_TOOLS.SELECT);
    clearEditorSelection();
  }, [clearEditorSelection, setCanvasTool, setPlacingLightOnSurface, setPlacingLightType]);

  const stopLightPlacement = useCallback(() => {
    setPlacingLightOnSurface(false);
  }, [setPlacingLightOnSurface]);

  const handlePlaceLightAtPoint = useCallback((point) => {
    if (ceilingLights.length >= MAX_CEILING_LIGHTS) {
      stopLightPlacement();
      return;
    }
    const nextLight = createCeilingLight(placingLightType, {
      patch: { position: [point.x, point.y - 0.02, point.z] },
    });
    const nextLights = normalizeCeilingLights([...(ceilingLights ?? []), nextLight]);
    updateLightingConfig({ ceilingLights: nextLights }, "place_ceiling_light", { coalesce: false });
    setLeftPanelTab("lighting");
    handleSelectLightNoFocus(nextLight.id);
    invalidateCanvas();
    if (nextLights.length >= MAX_CEILING_LIGHTS) stopLightPlacement();
  }, [ceilingLights, handleSelectLightNoFocus, invalidateCanvas, placingLightType, setLeftPanelTab, stopLightPlacement, updateLightingConfig]);

  const handleAddCeilingLight = useCallback((type) => {
    if (ceilingLights.length >= MAX_CEILING_LIGHTS) return;
    const nextLight = createCeilingLight(type, { roomConfig: config.roomConfig });
    const nextLights = normalizeCeilingLights([...(ceilingLights ?? []), nextLight]);
    updateLightingConfig({ ceilingLights: nextLights }, "add_ceiling_light", { coalesce: false });
    setLeftPanelTab("lighting");
    handleSelectLight(nextLight.id);
    invalidateCanvas();
  }, [ceilingLights, config.roomConfig, handleSelectLight, invalidateCanvas, setLeftPanelTab, updateLightingConfig]);

  const handleUpdateCeilingLight = useCallback((lightId, patch) => {
    if (patch?.castShadow === true) {
      const selectedAlreadyUsesShadow = ceilingLights.some(
        (light) => light.id === lightId && light.type === CEILING_LIGHT_TYPES.SPOT && light.castShadow === true,
      );
      const shadowCount = ceilingLights.filter(
        (light) => light.type === CEILING_LIGHT_TYPES.SPOT && light.castShadow === true,
      ).length;
      if (!selectedAlreadyUsesShadow && shadowCount >= MAX_SHADOW_SPOTLIGHTS) {
        toast?.(t("toasts.shadowBudgetReached", { max: MAX_SHADOW_SPOTLIGHTS }));
        return;
      }
    }
    updateLightingConfig({ ceilingLights: updateCeilingLight(ceilingLights, lightId, patch) });
    invalidateCanvas();
  }, [ceilingLights, invalidateCanvas, t, toast, updateLightingConfig]);

  const handleAddLocalLight = useCallback(() => {
    if (localLights.length >= MAX_LOCAL_LIGHTS) return;
    const target = orbitRef.current?.target ?? new Vector3();
    const nextLight = createLocalLight(LOCAL_LIGHT_TYPES.POINT, {
      position: [target.x, Math.max(0.2, target.y + 1.4), target.z],
    });
    updateLightingConfig({ localLights: [...localLights, nextLight] }, "add_local_light");
    setLeftPanelTab("lighting");
    handleSelectLight(nextLight.id, "local");
    invalidateCanvas();
  }, [handleSelectLight, invalidateCanvas, localLights, orbitRef, setLeftPanelTab, updateLightingConfig]);

  const handleUpdateLocalLight = useCallback((lightId, patch) => {
    updateLightingConfig({ localLights: updateLocalLight(localLights, lightId, patch) });
    invalidateCanvas();
  }, [invalidateCanvas, localLights, updateLightingConfig]);

  const clearSelectedLightIfRemoved = useCallback((lightId) => {
    if (selectedLightId !== lightId) return;
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
  }, [selectedLightId, setSelectedLightId, setSelectedLightKind, setSelectedLightObject]);

  const handleRemoveLocalLight = useCallback((lightId) => {
    updateLightingConfig({ localLights: removeLocalLight(localLights, lightId) });
    clearSelectedLightIfRemoved(lightId);
    invalidateCanvas();
  }, [clearSelectedLightIfRemoved, invalidateCanvas, localLights, updateLightingConfig]);

  const handleDuplicateLocalLight = useCallback((lightId) => {
    const nextLights = duplicateLocalLight(localLights, lightId);
    if (nextLights.length === localLights.length) return;
    const newLight = nextLights[nextLights.length - 1];
    updateLightingConfig({ localLights: nextLights });
    if (newLight) handleSelectLight(newLight.id, "local");
    invalidateCanvas();
  }, [handleSelectLight, invalidateCanvas, localLights, updateLightingConfig]);

  const handleUpdateSelectedLight = useCallback((lightId, patch) => {
    if (selectedLightKind === "local") {
      handleUpdateLocalLight(lightId, patch);
      return;
    }
    handleUpdateCeilingLight(lightId, patch);
  }, [handleUpdateCeilingLight, handleUpdateLocalLight, selectedLightKind]);

  const setTransformFromLight = useCallback(() => {
    if (!selectedLightObject || !selectedLightId) return;
    const { x, y, z } = selectedLightObject.position;
    handleUpdateSelectedLight(selectedLightId, { position: [x, y, z] });
  }, [handleUpdateSelectedLight, selectedLightId, selectedLightObject]);

  const handleRemoveCeilingLight = useCallback((lightId) => {
    updateLightingConfig({ ceilingLights: removeCeilingLight(ceilingLights, lightId) });
    clearSelectedLightIfRemoved(lightId);
    invalidateCanvas();
  }, [ceilingLights, clearSelectedLightIfRemoved, invalidateCanvas, updateLightingConfig]);

  const handleDuplicateCeilingLight = useCallback((lightId) => {
    const nextLights = duplicateCeilingLight(ceilingLights, lightId);
    if (nextLights.length === ceilingLights.length) return;
    const newLight = nextLights[nextLights.length - 1];
    updateLightingConfig({ ceilingLights: nextLights });
    if (newLight) handleSelectLight(newLight.id);
    invalidateCanvas();
  }, [ceilingLights, handleSelectLight, invalidateCanvas, updateLightingConfig]);

  const handleRemoveSelectedLight = useCallback((lightId) => {
    if (selectedLightKind === "local") {
      handleRemoveLocalLight(lightId);
      return;
    }
    handleRemoveCeilingLight(lightId);
  }, [handleRemoveCeilingLight, handleRemoveLocalLight, selectedLightKind]);

  const handleAutoDistribute = useCallback((count, type) => {
    const nextLights = previewDistributionLights ?? autoDistributeCeilingLights(count, type, config.roomConfig);
    if (nextLights.length === 0) return;
    updateLightingConfig({ ceilingLights: nextLights });
    setDistributionPreview({ showroomId: null, lights: null });
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
    invalidateCanvas();
  }, [config.roomConfig, invalidateCanvas, previewDistributionLights, setDistributionPreview, setSelectedLightId, setSelectedLightKind, setSelectedLightObject, updateLightingConfig]);

  const handlePreviewAutoDistribute = useCallback((count, type) => {
    const nextLights = autoDistributeCeilingLights(count, type, config.roomConfig);
    if (nextLights.length === 0) return;
    setDistributionPreview({ showroomId, lights: nextLights });
    invalidateCanvas();
  }, [config.roomConfig, invalidateCanvas, setDistributionPreview, showroomId]);

  const handleCancelAutoDistribute = useCallback(() => {
    setDistributionPreview({ showroomId: null, lights: null });
    invalidateCanvas();
  }, [invalidateCanvas, setDistributionPreview]);

  const handleAttachLightToCeiling = useCallback((lightId) => {
    const light = ceilingLights.find((item) => item.id === lightId);
    if (!light) return;
    const [lx, , lz] = light.position;
    handleUpdateCeilingLight(lightId, { position: [lx, ceilingHeightFromRoom(config.roomConfig), lz] });
  }, [ceilingLights, config.roomConfig, handleUpdateCeilingLight]);

  const handleAttachAllLightsToCeiling = useCallback(() => {
    updateLightingConfig({ ceilingLights: ceilingLights.map((light) => attachCeilingLightToCeiling(light, config.roomConfig)) });
    invalidateCanvas();
  }, [ceilingLights, config.roomConfig, invalidateCanvas, updateLightingConfig]);

  const handleCenterLightInView = useCallback((lightId) => {
    if (!orbitRef.current) return;
    const { x, z } = orbitRef.current.target;
    const localLight = localLights.find((light) => light.id === lightId);
    const y = localLight?.position?.[1] ?? ceilingHeightFromRoom(config.roomConfig);
    handleUpdateSelectedLight(lightId, { position: [x, y, z] });
  }, [config.roomConfig, handleUpdateSelectedLight, localLights, orbitRef]);

  const handleAimLightAtSelectedProduct = useCallback((lightId) => {
    const placementId = selectedPlacementId ?? lightAimPlacementId;
    if (!placementId) return;
    handleUpdateCeilingLight(lightId, { target: targetFromBounds(boundsByPlacementId[placementId]) });
  }, [boundsByPlacementId, handleUpdateCeilingLight, lightAimPlacementId, selectedPlacementId]);

  return {
    handleAddCeilingLight,
    handleAddLocalLight,
    handleAimLightAtSelectedProduct,
    handleAttachAllLightsToCeiling,
    handleAttachLightToCeiling,
    handleAutoDistribute,
    handleCancelAutoDistribute,
    handleCenterLightInView,
    handleDuplicateCeilingLight,
    handleDuplicateLocalLight,
    handlePlaceLightAtPoint,
    handlePreviewAutoDistribute,
    handleRemoveCeilingLight,
    handleRemoveLocalLight,
    handleRemoveSelectedLight,
    handleStartPlaceLightOnSurface,
    handleUpdateCeilingLight,
    handleUpdateLocalLight,
    handleUpdateSelectedLight,
    setTransformFromLight,
    stopLightPlacement,
  };
}
