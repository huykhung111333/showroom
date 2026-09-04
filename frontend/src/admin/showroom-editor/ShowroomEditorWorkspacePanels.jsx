import { EditorPanelResizeHandle, EditorPanelToggle } from "./EditorPanelChrome";
import { Inspector } from "./Inspector";
import { MediaGalleryInspector } from "./MediaGalleryInspector";
import { ScenePanel } from "./ScenePanel";

/**
 * Layout-only owner for the side panels. UI layout and selection remain
 * ephemeral, and the shell never writes to the persisted Showroom snapshot.
 */
export function ShowroomEditorWorkspacePanels({ children, shell }) {
  const s = shell;
  return (
    <div
      className={`v2-body${s.visitorPreviewActive ? " is-visitor-preview" : ""}`}
      style={{ "--v2-sidebar-w": `${s.editorLayout.leftCollapsed ? 38 : s.editorLayout.leftWidth}px`, "--v2-inspector-w": `${s.editorLayout.rightCollapsed ? 38 : s.editorLayout.rightWidth}px` }}
    >
      <aside className={`v2-sidebar${s.editorLayout.leftCollapsed ? " is-collapsed" : ""}${s.panelActivity.left ? " has-activity" : ""}`} aria-label={s.t("shell.showroomAssetsAndScene")}>
        <EditorPanelToggle side="left" collapsed={s.editorLayout.leftCollapsed} activity={s.panelActivity.left} onToggle={() => s.toggleEditorPanel("left")} t={s.t} />
        <ScenePanel
          adminApiKey={s.adminApiKey} assets={s.assets} assetQuery={s.sceneAssetQuery} gallery={s.config.gallery}
          thumbnailAssetId={s.config.thumbnailAssetId} tab={s.leftPanelTab} onTabChange={s.handleLeftPanelTabChange}
          onAssetsChange={s.setAssets} onClearThumbnailAsset={s.clearThumbnailAsset} onCaptureThumbnail={s.handleCaptureThumbnail}
          placements={s.placements} selectedPlacementId={s.selectedPlacementId} selectedPlacementIds={s.selectedPlacementIds}
          onBatchLayout={s.applyBatchLayout} onAddAsset={s.addAssetAtView} onDuplicate={s.duplicatePlacement}
          onRemove={s.removePlacement} onSelect={s.handleSelectPlacement} onToggleLock={s.handleToggleLock}
          onToggleVisible={s.handleToggleVisible} navigation={s.navigation} navigationAnalysis={s.navigationAnalysis}
          placingWaypoint={s.placingWaypoint} selectedWaypointId={s.selectedWaypointId}
          onArmWaypointPlacement={s.armWaypointPlacement} onCancelWaypointPlacement={s.cancelWaypointPlacement}
          onSelectWaypoint={s.handleSelectWaypoint} onHoverWaypoint={s.setHoveredWaypointId}
          onEyeHeight={s.handleEyeHeightChange} onPreviewFromSpawn={s.previewFromSpawn} onRoom={s.updateRoomConfig}
          onSetNavigationMode={s.handleSetNavigationMode} onSetSpawnFromCamera={s.setSpawnFromCamera}
          onSpawn={s.handleSpawnPatch} roomConfig={s.config.roomConfig} spaceType={s.config.spaceType}
          environmentConfig={s.config.environmentConfig ?? {}} exteriorConfig={s.config.exteriorConfig}
          environments={s.readyEnvironments} onEnvironment={s.updateEnvironmentConfig} onExterior={s.updateExteriorConfig} onApplyLookPreset={s.applyLookPreset}
          canAutoDistribute={s.config.spaceType === "INFINITE_STUDIO" || (
            Number.isFinite(Number(s.config.roomConfig?.width)) && Number(s.config.roomConfig.width) > 0
            && Number.isFinite(Number(s.config.roomConfig?.depth)) && Number(s.config.roomConfig.depth) > 0
          )}
          ceilingLights={s.ceilingLights} localLights={s.localLights} lightingConfig={s.renderedLightingConfig}
          qualityPreviewTier={s.qualityPreviewTier} resolvedQualityTier={s.quality.tier} isLegacyLighting={s.isLegacyLighting}
          previewModernLighting={s.previewModernLighting} selectedLightId={s.selectedLightId}
          onLighting={s.previewModernLighting ? s.handleUpdateModernLightingPreview : s.updateLightingConfig}
          onQualityPreviewTierChange={s.setQualityPreviewTier} onApplyModernLighting={s.handleApplyModernLighting}
          onAttachAllToCeiling={s.handleAttachAllLightsToCeiling} onCancelModernLightingPreview={s.handleCancelModernLightingPreview}
          onPreviewModernLighting={s.handlePreviewModernLighting} onAddLight={s.handleAddCeilingLight}
          onSelectLight={s.handleSelectLightNoFocus} onSelectLocalLight={(lightId) => s.handleSelectLightNoFocus(lightId, "local")}
          onUpdateLight={s.handleUpdateCeilingLight} onRemoveLight={s.handleRemoveCeilingLight}
          onDuplicateLight={s.handleDuplicateCeilingLight} onAddLocalLight={s.handleAddLocalLight}
          onUpdateLocalLight={s.handleUpdateLocalLight} onRemoveLocalLight={s.handleRemoveLocalLight}
          onDuplicateLocalLight={s.handleDuplicateLocalLight} onAutoDistribute={s.handleAutoDistribute}
          onCancelAutoDistribute={s.handleCancelAutoDistribute} onPreviewAutoDistribute={s.handlePreviewAutoDistribute}
          distributionPreviewActive={Boolean(s.previewDistributionLights)} onPlaceOnSurface={s.handleStartPlaceLightOnSurface}
          placingOnSurface={s.placingLightOnSurface}
        />
      </aside>
      <EditorPanelResizeHandle side="left" value={s.editorLayout.leftWidth} onResize={(delta) => s.resizeEditorPanel("left", delta)} t={s.t} />
      {children}
      <EditorPanelResizeHandle side="right" value={s.editorLayout.rightWidth} disabled={s.editorLayout.rightCollapsed} onResize={(delta) => s.resizeEditorPanel("right", delta)} t={s.t} />
      <aside className={`v2-inspector${s.editorLayout.rightCollapsed ? " is-collapsed" : ""}${s.panelActivity.right ? " has-activity" : ""}`} aria-label={s.t("shell.showroomInspector")}>
        <EditorPanelToggle side="right" collapsed={s.editorLayout.rightCollapsed} activity={s.panelActivity.right} onToggle={() => s.toggleEditorPanel("right")} t={s.t} />
        {s.leftPanelTab === "media" ? (
          <MediaGalleryInspector
            adminApiKey={s.adminApiKey} assets={s.assets} gallery={s.config.gallery} thumbnailAssetId={s.config.thumbnailAssetId}
            selectedAssetId={s.selectedMediaAssetId} onAddGalleryImage={s.addGalleryImage} onAssetsChange={s.setAssets}
            onCaptureGalleryImage={s.handleCaptureGalleryImage} onRemoveGalleryImage={s.removeGalleryImage}
            onReorderGalleryImage={s.reorderGalleryImage} onSelectMediaAsset={s.setSelectedMediaAssetId}
            onSetDefaultGalleryImage={s.setDefaultGalleryImage} onSetThumbnailAsset={s.setThumbnailAsset}
            onUpdateGalleryImage={s.updateGalleryImage}
          />
        ) : (
          <Inspector
            ceilingLights={s.ceilingLights} config={s.config} placement={s.selectedPlacement} waypoint={s.selectedWaypoint}
            light={s.selectedLight} linkedProducts={s.selectedPlacement?.assetId === s.linkedProductsAssetId ? s.linkedProducts : []}
            productsLoading={s.productsLoading} checklist={s.checklist} checklistLoading={s.checklistLoading}
            onChecklistIssue={s.focusReadinessIssue} onConfig={s.updateConfig} onRoom={s.updateRoomConfig}
            onUpdateCeilingLight={s.handleUpdateSelectedLight}
            onRemoveCeilingLight={s.handleRemoveSelectedLight} onAttachLightToCeiling={s.handleAttachLightToCeiling}
            onCenterLightInView={s.handleCenterLightInView} onAimLightAtSelectedProduct={s.handleAimLightAtSelectedProduct}
            onPlacement={s.handlePlacementPatch} onWaypoint={s.handleUpdateWaypoint} onSetEntryWaypoint={s.handleSetEntryWaypoint}
            onConnectWaypoints={s.handleConnectWaypoints} onDisconnectWaypoints={s.handleDisconnectWaypoints}
            onRemoveWaypoint={s.handleRemoveWaypoint} getWaypointReferences={s.waypointReferences}
            onSelectWaypoint={s.handleSelectWaypoint} onPreviewFromWaypoint={s.startWaypointPreview}
            onUnlockPlacement={s.handleUnlockPlacement} onCreateProduct={s.openProductCreateDialog}
            onRefreshProducts={s.refreshLinkedProducts} onPlaceOnFloor={s.placeSelectedOnFloor}
            canPlaceOnFloor={Boolean(s.selectedPlacement && !s.selectedPlacement.editorLocked && s.selectedObject && s.selectedModel)}
            canAimLightAtSelectedProduct={Boolean((s.selectedPlacementId ?? s.lightAimPlacementId) && s.boundsByPlacementId[s.selectedPlacementId ?? s.lightAimPlacementId])}
            autoBounds={s.boundsByPlacementId[s.selectedPlacementId]} showroomId={s.showroomId} adminApiKey={s.adminApiKey}
            draftVersion={s.draftVersion} isDirty={s.isDirty} onRestoreDraftRevision={s.restoreDraftRevision}
          />
        )}
      </aside>
    </div>
  );
}
