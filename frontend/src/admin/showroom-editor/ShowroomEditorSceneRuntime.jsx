import { ScenePreparationCoordinator } from "../../scene-preparation/ScenePreparationCoordinator";
import { ShowroomV2Scene } from "../../showroom-v2/ShowroomV2Scene";
import { SceneWarmupBridge } from "../../showroom-v2/SceneWarmupBridge";
import { ShowroomPostProcessing } from "../../showroom-v2/ShowroomPostProcessing";
import { CANVAS_TOOLS } from "../../showroom-v2/editorInteraction";
import { CeilingLightPlacementController } from "./CeilingLightPlacementController";
import { CanvasPerformanceBridge } from "./CanvasBridges";

/**
 * The R3F scene/readiness boundary for the Showroom editor. DOM shell and
 * editor-session orchestration stay outside this component; canvas children
 * remain a slot while their controller extraction is staged separately.
 */
export function ShowroomEditorSceneRuntime({
  activeCanvasTool,
  boundsByPlacementId,
  canvasVersionKey,
  ceilingLights,
  children,
  combinedLoading,
  config,
  display,
  handleCanvasInvalidateReady,
  handleCanvasPlacementClick,
  handleCanvasPlacementDoubleClick,
  handleEnvironmentError,
  handleEnvironmentLoad,
  handlePlaceLightAtPoint,
  handlePlacementBounds,
  handlePlacementModelError,
  handlePlacementModelLoad,
  handlePlacementModelRef,
  handlePlacementObjectRef,
  handleSceneMetrics,
  handleSceneReady,
  handleSelectLight,
  hoveredPlacementId,
  invalidateCanvas,
  leftPanelTab,
  lifecycle,
  lifecycleState,
  lightPlacementSnapEnabled,
  lightPlacementSnapStep,
  lightingRuntime,
  modifierState,
  placingLightOnSurface,
  placingLightType,
  placementsCount,
  quality,
  runtimePlacements,
  runtimeSceneConfig,
  selectedLightId,
  selectedPlacementId,
  setHoveredPlacement,
  shadowMapSize,
  t,
  toast,
  visitorPreviewActive,
}) {
  return (
    <>
      <CanvasPerformanceBridge
        versionKey={canvasVersionKey}
        onInvalidateReady={handleCanvasInvalidateReady}
        onMetrics={handleSceneMetrics}
      />
      <ScenePreparationCoordinator
        active={lifecycleState.status === "preparing"}
        generation={lifecycleState.generation}
        onPrepared={lifecycle.completeRendererPreparation}
        timeoutMs={quality.tier === "constrained" ? 6_000 : 4_000}
      />
      {placementsCount > 0 && (
        <SceneWarmupBridge active={combinedLoading} invalidate={invalidateCanvas} onReady={handleSceneReady} />
      )}
      {placingLightOnSurface && (
        <CeilingLightPlacementController
          active
          cameraGestureActive={modifierState.dragging || modifierState.altKey || modifierState.spaceKey}
          existingLights={ceilingLights}
          lightType={placingLightType}
          onInvalid={() => toast?.(t("toasts.couldNotFindCeilingPoint"))}
          onPlace={handlePlaceLightAtPoint}
          roomConfig={config.roomConfig}
          snapEnabled={lightPlacementSnapEnabled}
          snapStep={lightPlacementSnapStep}
          spaceType={config.spaceType}
        />
      )}
      <ShowroomV2Scene
        allowShadows={quality.shadowEnabled}
        boundsByPlacementId={boundsByPlacementId}
        editorDisplay={display}
        showroom={runtimeSceneConfig}
        placements={runtimePlacements}
        mode={visitorPreviewActive ? "viewer" : "editor"}
        selectedPlacementId={visitorPreviewActive ? null : selectedPlacementId}
        selectedLightId={visitorPreviewActive ? null : selectedLightId}
        hoveredPlacementId={visitorPreviewActive ? null : hoveredPlacementId}
        showLightHelpers={!visitorPreviewActive && leftPanelTab === "lighting"}
        onLightClick={(lightId, lightKind) => {
          if (
            !placingLightOnSurface
            && activeCanvasTool !== CANVAS_TOOLS.CAMERA
            && !modifierState.dragging
          ) handleSelectLight(lightId, lightKind);
        }}
        onPlacementBounds={handlePlacementBounds}
        onPlacementClick={handleCanvasPlacementClick}
        onPlacementDoubleClick={handleCanvasPlacementDoubleClick}
        onPlacementHover={setHoveredPlacement}
        onPlacementModelError={handlePlacementModelError}
        onPlacementModelLoad={handlePlacementModelLoad}
        onPlacementObjectRef={handlePlacementObjectRef}
        onPlacementModelRef={handlePlacementModelRef}
        onEnvironmentError={handleEnvironmentError}
        onEnvironmentLoad={handleEnvironmentLoad}
        shadowMapSize={shadowMapSize}
      >
        {children}
      </ShowroomV2Scene>
      <ShowroomPostProcessing
        effects={lightingRuntime.postProcessing}
        quality={quality}
        transparentShadowMode={lightingRuntime.transparentShadowMode}
      />
    </>
  );
}
