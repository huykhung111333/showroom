/* eslint-disable react-hooks/refs -- a local rendering contract forwards refs without reading their current values. */
import { Canvas } from "@react-three/fiber";
import { FpsCounter } from "../../canvas/FpsCounter";
import { formatMetric } from "../../showroom-v2/scenePerformance";
import { MAX_CEILING_LIGHTS } from "../../showroom-v2/ceilingLights";
import { CanvasResourceBridge } from "./CanvasBridges";
import { CanvasAssetLoadingOverlay, CanvasGuidance, CanvasSceneRecoveryNotice, FloatingCanvasToolbar, ViewGizmo } from "./CanvasToolbarOverlays";
import { CeilingLightPlacementToolbar } from "./CeilingLightPlacementController";
import { ShowroomEditorCameraOwner } from "./ShowroomEditorCameraOwner";
import { ShowroomEditorSceneRuntime } from "./ShowroomEditorSceneRuntime";
import { ShowroomEditorSelectionLayer } from "./ShowroomEditorSelectionLayer";

/** Canvas workspace boundary. It contains no persisted editor state. */
export function ShowroomEditorViewport({ viewport }) {
  const v = viewport;
  const showLoadingOverlay = !v.sceneReady && !v.lifecycleFailed && v.placements.length > 0;
  return (
    <main className={`v2-viewport ${v.viewportInteractionClass}${showLoadingOverlay ? " is-scene-loading" : ""}`} ref={v.viewportRef}>
      <CeilingLightPlacementToolbar
        active={v.placingLightOnSurface} count={v.ceilingLights.length} lightType={v.placingLightType}
        max={MAX_CEILING_LIGHTS} onDone={v.stopLightPlacement} onLightTypeChange={v.setPlacingLightType}
        onSnapEnabledChange={v.setLightPlacementSnapEnabled} onSnapStepChange={v.setLightPlacementSnapStep}
        snapEnabled={v.lightPlacementSnapEnabled} snapStep={v.lightPlacementSnapStep}
      />
      <FloatingCanvasToolbar
        activeTool={v.activeCanvasTool} canFocusSelected={Boolean(v.selectedPlacement || v.selectedWaypoint || v.selectedLight)}
        canRedo={v.redoCount > 0} canUndo={v.undoCount > 0} canUseSelectionTools={Boolean(v.selectedPlacement)}
        display={v.display} isolateSelected={v.viewportOptions.isolateSelected} isFullscreen={v.isFullscreen}
        shortcutsOpen={v.shortcutsOpen} transformMode={v.transformMode} onCycleViewMode={v.cycleEditorViewMode}
        onFocusSelected={() => v.executeEditorCommand("focus")} onFullscreen={v.toggleFullscreen}
        onIsolateSelected={v.toggleIsolateSelected} onRedo={() => v.executeEditorCommand("redo")}
        onResetView={v.resetCameraView} onSetTool={(tool) => v.executeEditorCommand(`tool:${tool}`)}
        onToggleShortcuts={() => v.setShortcutsOpen((value) => !value)} onToggleBounds={() => v.toggleEditorDisplayFlag("bounds")}
        onToggleGrid={() => v.toggleEditorDisplayFlag("grid")} onToggleHelpers={() => v.toggleEditorDisplayFlag("helpers")}
        onToggleSnap={() => v.setTransformSnap((current) => ({ ...current, enabled: !current.enabled }))}
        onUndo={() => v.executeEditorCommand("undo")} transformSnap={v.transformSnap}
      />
      <div className="v2-editor-fps" title={v.t("shell.fpsTitle")}><FpsCounter fps={v.sceneMetrics.fps} measureWhenMissing={false} /></div>
      <CanvasResourceBridge onProgress={v.handleResourceProgress} />
      <Canvas
        key={v.sceneGeneration} dpr={v.canvasDpr} frameloop="demand" gl={v.canvasGl} shadows={v.canvasShadows}
        camera={v.canvasCamera} onPointerDown={v.handleCanvasPointerDown} onPointerMissed={v.handlePointerMissed}
        onPointerUp={v.handleCanvasPointerUp}
      >
        <ShowroomEditorSceneRuntime
          activeCanvasTool={v.activeCanvasTool} boundsByPlacementId={v.boundsByPlacementId} canvasVersionKey={v.canvasVersionKey}
          ceilingLights={v.ceilingLights} combinedLoading={v.combinedLoading} config={v.config} display={v.display}
          handleCanvasInvalidateReady={v.handleCanvasInvalidateReady} handleCanvasPlacementClick={v.handleCanvasPlacementClick}
          handleCanvasPlacementDoubleClick={v.handlePlacementDoubleClick} handleEnvironmentError={v.handleEnvironmentError}
          handleEnvironmentLoad={v.handleEnvironmentLoad} handlePlaceLightAtPoint={v.handlePlaceLightAtPoint}
          handlePlacementBounds={v.handlePlacementBounds} handlePlacementModelError={v.handlePlacementModelError}
          handlePlacementModelLoad={v.handlePlacementModelLoad} handlePlacementModelRef={v.handlePlacementModelRef}
          handlePlacementObjectRef={v.handlePlacementObjectRef} handleSceneMetrics={v.handleSceneMetrics}
          handleSceneReady={v.handleSceneReady} handleSelectLight={v.handleSelectLight} hoveredPlacementId={v.hoveredPlacementId}
          invalidateCanvas={v.invalidateCanvas} leftPanelTab={v.leftPanelTab} lifecycle={v.lifecycle} lifecycleState={v.lifecycleState}
          lightPlacementSnapEnabled={v.lightPlacementSnapEnabled} lightPlacementSnapStep={v.lightPlacementSnapStep}
          lightingRuntime={v.lightingRuntime} modifierState={v.modifierState} placingLightOnSurface={v.placingLightOnSurface}
          placingLightType={v.placingLightType} placementsCount={v.placements.length} quality={v.quality}
          runtimePlacements={v.runtimePlacements} runtimeSceneConfig={v.runtimeSceneConfig} selectedLightId={v.selectedLightId}
          selectedPlacementId={v.selectedPlacementId} setHoveredPlacement={v.setHoveredPlacement} shadowMapSize={v.quality.shadowMapSize}
          t={v.t} toast={v.toast} visitorPreviewActive={v.visitorPreviewActive}
        >
          <ShowroomEditorSelectionLayer
            activeTransformMode={v.activeTransformMode} clearEditorSelection={v.clearEditorSelection} eyeHeight={v.eyeHeight}
            handlePlaceWaypointAt={v.handlePlaceWaypointAt} handleWaypointMarkerClick={v.handleWaypointMarkerClick}
            hoveredWaypointId={v.hoveredWaypointId} invalidateCanvas={v.invalidateCanvas} leftPanelTab={v.leftPanelTab}
            navigation={v.navigation} navigationAnalysis={v.navigationAnalysis} orbitRef={v.orbitRef} placingWaypoint={v.placingWaypoint}
            selectedLight={v.selectedLight} selectedLightId={v.selectedLightId} selectedLightObject={v.selectedLightObject}
            selectedObject={v.selectedObject} selectedPlacement={v.selectedPlacement} selectedWaypoint={v.selectedWaypoint}
            selectedWaypointId={v.selectedWaypointId} selectedWaypointObject={v.selectedWaypointObject}
            setModifierState={v.setModifierState} setSelectedLightObject={v.setSelectedLightObject}
            setSelectedWaypointObject={v.setSelectedWaypointObject} setSpawnObject={v.setSpawnObject}
            setTransformDragging={v.setTransformDragging} setTransformFromLight={v.setTransformFromLight}
            setTransformFromObject={v.setTransformFromObject} setTransformFromWaypoint={v.setTransformFromWaypoint}
            setSpawnFromObject={v.setSpawnFromObject} spawnObject={v.spawnObject} spawnPoint={v.spawnPoint}
            spawnRef={v.spawnRef} transformSnap={v.transformSnap} transformSnapBypassed={v.transformSnapBypassed}
            visitorPreviewActive={v.visitorPreviewActive} waypointPreviewId={v.waypointPreviewId}
          />
        </ShowroomEditorSceneRuntime>
        <ShowroomEditorCameraOwner
          activeTool={v.activeCanvasTool} invalidateCanvas={v.invalidateCanvas} modifierState={v.modifierState}
          orbitRef={v.orbitRef} setModifierState={v.setModifierState} transformDragging={v.transformDragging}
          waypointPreviewId={v.waypointPreviewId} waypointPreviewPoseRef={v.waypointPreviewPoseRef}
        />
      </Canvas>
      {v.visitorPreviewActive && <div className="v2-visitor-preview-controls" role="status"><span>{v.t("shell.visitorPreviewHint")}</span><button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={v.exitVisitorPreview}>{v.t("shell.exitVisitorPreview")}</button></div>}
      {v.waypointPreviewId && !v.visitorPreviewActive && <div className="v2-waypoint-preview-controls" role="status"><span>{v.t("waypointInspector.previewGuidance")}</span><button type="button" className="v2-toolbar-btn" onClick={v.cancelWaypointPreview}>{v.t("waypointInspector.cancelPreview")}</button><button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={v.saveWaypointPreview}>{v.t("waypointInspector.savePreview")}</button></div>}
      {!v.visitorPreviewActive && !v.coachDismissed && !v.waypointPreviewId && <div className="v2-canvas-coach" role="note"><span>{v.t("shell.coachMarkHint")}</span><button type="button" onClick={v.dismissCoachMark}>{v.t("shell.dismiss")}</button></div>}
      {showLoadingOverlay && <CanvasAssetLoadingOverlay errors={v.resourceProgress.errors} loaded={v.loadedCriticalAssets} percent={v.loadingPercent} total={v.expectedModelUrls.length} />}
      {v.lifecycleFailed && <CanvasSceneRecoveryNotice failedCount={Object.values(v.lifecycleState.resources).filter((state) => ["failed", "timed_out"].includes(state)).length} onRetry={v.retryFailedSceneAssets} />}
      {v.sceneReady && !v.visitorPreviewActive && <ViewGizmo onReset={v.resetCameraView} onView={v.setCameraView} />}
      {!v.visitorPreviewActive && <CanvasGuidance empty={v.placements.length === 0 && !v.placingLightOnSurface} onBrowseAssets={v.handleBrowseAssets} />}
      {!v.visitorPreviewActive && <div className="v2-statusbar" tabIndex={0} aria-label={v.t("shell.statusBar")}>
        <span className="v2-statusbar-item v2-statusbar-item--hint">{v.canvasHint}</span><span className="v2-statusbar-sep" />
        <span>{v.t("shell.placementsCount", { count: v.placements.length })}</span><span className="v2-statusbar-sep" />
        <span className={`v2-statusbar-item v2-scene-health v2-scene-health--${v.sceneHealth.level}`}>{v.sceneHealth.label}</span><span className="v2-statusbar-sep" />
        <span>{v.t("shell.callsCount", { count: v.sceneMetrics.drawCalls })}</span><span>{v.t("shell.trisCount", { count: formatMetric(v.sceneMetrics.triangles) })}</span><span>{v.t("shell.texturesCount", { count: v.sceneMetrics.textures })}</span>
        <span>{v.t("shell.lightCounts", { count: v.ceilingLights.length, shadows: v.ceilingLights.filter((light) => light.type === "spot" && light.castShadow === true).length })}</span><span className="v2-statusbar-sep" />
        <span>{v.sceneMetrics.p95FrameTimeMs == null ? v.t("shell.msDash") : v.t("shell.msP95", { value: v.sceneMetrics.p95FrameTimeMs })}</span><span className="v2-statusbar-sep" />
        <span className="v2-statusbar-item v2-statusbar-item--highlight">{v.display.mode}</span><span>{v.display.grid ? v.t("shell.grid") : v.t("shell.noGrid")}</span><span>{v.display.bounds ? v.t("shell.bounds") : v.t("shell.noBounds")}</span><span className="v2-statusbar-sep" />
        <span>{v.combinedLoading ? v.t("shell.loadingCount", { loaded: v.loadedCriticalAssets, total: v.expectedModelUrls.length }) : v.t("shell.assetsReady")}</span><span className="v2-statusbar-sep" /><span>{v.config.spaceType?.replaceAll("_", " ")}</span>
      </div>}
    </main>
  );
}
