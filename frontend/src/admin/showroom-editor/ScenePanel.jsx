import { memo, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Box, Camera, Check, ChevronDown, Eye, EyeOff, Image, ImagePlus, Lock, Package, Plus, Search, Trash2, Unlock } from "lucide-react";
import { LightingPanel } from "./LightingPanel";
import { WaypointsPanel } from "./WaypointsPanel";
import { AssetPreviewThumb, ImageLightbox, PlacementActionMenu, ShowroomAssetUpload } from "./MediaAssetWidgets";
import { upsertAsset } from "../showroomEditorHelpers";
import { AssetPickerShell } from "../primitives/AssetPickerShell";
import { normalizeGallery } from "../../stores/mediaGallery.js";
import { PanelMeta, PanelStatus } from "./InspectorFields";
import {
  EDITOR_WORKSPACE_CONTEXTS,
  SHOWROOM_LOOK_SECTIONS,
  canNavigateEditorPanel,
  getDefaultPanelForWorkspaceContext,
  getWorkspaceContextForPanel,
} from "./editorWorkspaceContext.js";

/**
 * X3 (MAINT-001): the editor's left sidebar (scene outliner / asset library
 * / media tabs), extracted verbatim out of ShowroomEditorPage.jsx — no
 * behavior change, just moved. ThumbnailPanel is grouped in with it since
 * it's only ever rendered from ScenePanel's "media" tab. See
 * tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export const ScenePanel = memo(function ScenePanel({
  adminApiKey,
  assets,
  assetQuery,
  gallery,
  thumbnailAssetId,
  tab,
  onTabChange,
  placements,
  selectedPlacementId,
  selectedPlacementIds = [],
  onBatchLayout,
  onAddAsset,
  onAssetsChange,
  onClearThumbnailAsset,
  onCaptureThumbnail,
  onDuplicate,
  onRemove,
  onSelect,
  onToggleLock,
  onToggleVisible,
  navigation,
  navigationAnalysis,
  placingWaypoint,
  selectedWaypointId,
  onArmWaypointPlacement,
  onCancelWaypointPlacement,
  onSelectWaypoint,
  onHoverWaypoint,
  onEyeHeight,
  onPreviewFromSpawn,
  onRoom,
  onSetNavigationMode,
  onSetSpawnFromCamera,
  onSpawn,
  roomConfig,
  spaceType,
  ceilingLights,
  localLights,
  canAutoDistribute,
  environmentConfig,
  exteriorConfig,
  environments,
  isLegacyLighting,
  lightingConfig,
  qualityPreviewTier,
  resolvedQualityTier,
  previewModernLighting,
  selectedLightId,
  onLighting,
  onQualityPreviewTierChange,
  onApplyModernLighting,
  onAttachAllToCeiling,
  onCancelModernLightingPreview,
  onPreviewModernLighting,
  onAddLight,
  onSelectLight,
  onSelectLocalLight,
  onUpdateLight,
  onRemoveLight,
  onDuplicateLight,
  onAddLocalLight,
  onUpdateLocalLight,
  onRemoveLocalLight,
  onDuplicateLocalLight,
  onEnvironment,
  onExterior,
  onApplyLookPreset,
  onAutoDistribute,
  onCancelAutoDistribute,
  onPreviewAutoDistribute,
  distributionPreviewActive,
  onPlaceOnSurface,
  placingOnSurface,
}) {
  const { t } = useTranslation("showroomEditor");
  const [query, setQuery] = useState("");
  const [assetSearch, setAssetSearch] = useState("");
  const [placementFilter, setPlacementFilter] = useState("all");
  const [assetFilter, setAssetFilter] = useState("all");
  const [lookSection, setLookSection] = useState(SHOWROOM_LOOK_SECTIONS.SPACE);
  const [compactMenu, setCompactMenu] = useState(null);
  const [assetUploadBusy, setAssetUploadBusy] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const normalizedQuery = query.trim().toLowerCase();
  const usedAssetIds = useMemo(() => new Set(placements.map((placement) => placement.assetId)), [placements]);
  const assetPreviewById = useMemo(() => {
    const map = new Map();
    for (const asset of assets) map.set(asset.id, asset.previewImage?.publicUrl ?? null);
    return map;
  }, [assets]);
  // Feeds ThumbnailPanel's current-selection preview lookup only (not a
  // pickable list) — must also match a pending capture's LOCAL placeholder
  // (see localCaptureRepository.js) so the preview doesn't go blank while
  // autosave is deliberately holding off on promoting it. MediaGalleryInspector
  // has its own separate READY-only imageAssets for the actual "pick an
  // existing image" library list, which correctly excludes local placeholders.
  const imageAssets = useMemo(
    () => assets.filter((asset) => asset.kind === "IMAGE" && (asset.status === "READY" || asset.status === "LOCAL")),
    [assets],
  );
  const libraryAssets = assetQuery?.items ?? assets;
  const filteredAssets = useMemo(() => {
    return libraryAssets
      .filter((asset) => {
        if (assetFilter === "model") return asset.kind === "MODEL";
        if (assetFilter === "image") return asset.kind === "IMAGE";
        if (assetFilter === "preview") return Boolean(asset.previewImage?.publicUrl);
        if (assetFilter === "no-preview") return !asset.previewImage?.publicUrl;
        if (assetFilter === "used") return usedAssetIds.has(asset.id);
        if (assetFilter === "unused") return !usedAssetIds.has(asset.id);
        return true;
      });
  }, [assetFilter, libraryAssets, usedAssetIds]);
  const filteredPlacements = useMemo(() => {
    return placements
      .filter((placement) => {
        if (placementFilter === "product") return Boolean(placement.linkedProductId);
        if (placementFilter === "decoration") return placement.isInteractive === false;
        if (placementFilter === "locked") return Boolean(placement.editorLocked);
        if (placementFilter === "hidden") return placement.visible === false;
        return true;
      })
      .filter((placement) =>
        `${placement.instanceLabel ?? ""} ${placement.asset?.key ?? ""}`.toLowerCase().includes(normalizedQuery),
      );
  }, [placements, normalizedQuery, placementFilter]);
  const showSearch = tab === "scene" ? placements.length > 0 : tab === "assets";
  const assetLoading = Boolean(assetQuery?.model.loading || assetQuery?.image.loading);
  const assetError = assetQuery?.model.error ?? assetQuery?.image.error ?? null;
  const assetTotal = (assetQuery?.model.total ?? 0) + (assetQuery?.image.total ?? 0);
  const canLoadMoreModels = assetFilter !== "image" && Boolean(assetQuery?.model.canLoadMore);
  const canLoadMoreImages = assetFilter !== "model" && Boolean(assetQuery?.image.canLoadMore);
  const workspaceContext = getWorkspaceContextForPanel(tab);
  const workspaceOptions = [
    { id: EDITOR_WORKSPACE_CONTEXTS.SCENE, label: t("scenePanel.sceneTab") },
    { id: EDITOR_WORKSPACE_CONTEXTS.LOOK, label: t("scenePanel.lookTab") },
    { id: EDITOR_WORKSPACE_CONTEXTS.VISITOR, label: t("scenePanel.visitorTab") },
  ];
  const sceneSurfaceOptions = [
    { id: "scene", label: t("scenePanel.objectsTab") },
    { id: "assets", label: t("scenePanel.assetsTab") },
    { id: "media", label: t("scenePanel.mediaTab") },
  ];
  const lookSectionOptions = [
    { id: SHOWROOM_LOOK_SECTIONS.SPACE, label: t("scenePanel.lookSectionSpace") },
    { id: SHOWROOM_LOOK_SECTIONS.ENVIRONMENT, label: t("scenePanel.lookSectionEnvironment") },
    { id: SHOWROOM_LOOK_SECTIONS.LIGHTING, label: t("scenePanel.lookSectionLighting") },
    { id: SHOWROOM_LOOK_SECTIONS.POST_PROCESSING, label: t("scenePanel.lookSectionPostProcessing") },
  ];
  const workspaceLabel = workspaceOptions.find((option) => option.id === workspaceContext)?.label ?? t("scenePanel.sceneTab");
  const sceneSurfaceLabel = sceneSurfaceOptions.find((option) => option.id === tab)?.label ?? t("scenePanel.objectsTab");
  const lookSectionLabel = lookSectionOptions.find((option) => option.id === lookSection)?.label ?? t("scenePanel.lookSectionSpace");
  const resetFilters = () => {
    setQuery("");
    setAssetSearch("");
    assetQuery?.setQuery("");
    setPlacementFilter("all");
    setAssetFilter("all");
  };
  const canChangePanel = (nextPanel) => canNavigateEditorPanel({
    currentPanel: tab,
    nextPanel,
    hasActiveUpload: assetUploadBusy,
  });
  const requestTabChange = (nextPanel) => {
    if (!canChangePanel(nextPanel)) return false;
    onTabChange(nextPanel);
    return true;
  };
  const selectWorkspaceContext = (context) => {
    if (!requestTabChange(getDefaultPanelForWorkspaceContext(context))) return;
    resetFilters();
    setCompactMenu(null);
  };
  const selectSceneSurface = (panel) => {
    if (!requestTabChange(panel)) return;
    resetFilters();
    setCompactMenu(null);
  };
  const selectLookSection = (section) => {
    setLookSection(section);
    setCompactMenu(null);
  };

  return (
    <div className="v2-panel">
      <div className="v2-panel-tabs v2-panel-tabs--workspace" role="tablist" aria-label={t("scenePanel.workspaceContexts")}>
          {workspaceOptions.map(({ id: context, label: title }) => {
          const targetPanel = getDefaultPanelForWorkspaceContext(context);
          const navigationDisabled = !canChangePanel(targetPanel);
          return (
            <button
              key={context}
              id={`v2-workspace-tab-${context}`}
              type="button"
              role="tab"
              aria-controls="v2-panel-content"
              aria-selected={workspaceContext === context}
              aria-label={title}
              tabIndex={workspaceContext === context ? 0 : -1}
              className={workspaceContext === context ? "active" : ""}
              disabled={navigationDisabled}
              title={navigationDisabled ? t("scenePanel.finishOrCancelUpload") : title}
              onClick={() => selectWorkspaceContext(context)}
              onKeyDown={handlePanelTabKeyDown}
            >
              <span>{title}</span>
            </button>
          );
        })}
      </div>
      <div className="v2-workspace-compact">
        <CompactSwitcher
          ariaLabel={t("scenePanel.workspaceContexts")}
          buttonLabel={t("scenePanel.workspaceSwitcher", { workspace: workspaceLabel })}
          categoryLabel={t("scenePanel.workspaceLabel")}
          menuId="compact-workspace-menu"
          onSelect={(context) => selectWorkspaceContext(context)}
          onToggle={() => setCompactMenu((menu) => menu === "workspace" ? null : "workspace")}
          open={compactMenu === "workspace"}
          options={workspaceOptions}
          value={workspaceContext}
          disabled={assetUploadBusy}
          disabledTitle={t("scenePanel.finishOrCancelUpload")}
        />
        {workspaceContext === EDITOR_WORKSPACE_CONTEXTS.SCENE && (
          <CompactSwitcher
            ariaLabel={t("scenePanel.sceneActions")}
            buttonLabel={t("scenePanel.sceneSwitcher", { section: sceneSurfaceLabel })}
            categoryLabel={t("scenePanel.sectionLabel")}
            menuId="compact-scene-surface-menu"
            onSelect={(panel) => selectSceneSurface(panel)}
            onToggle={() => setCompactMenu((menu) => menu === "scene" ? null : "scene")}
            open={compactMenu === "scene"}
            options={sceneSurfaceOptions}
            value={tab}
            disabled={assetUploadBusy}
            disabledTitle={t("scenePanel.finishOrCancelUpload")}
          />
        )}
        {workspaceContext === EDITOR_WORKSPACE_CONTEXTS.LOOK && (
          <CompactSwitcher
            ariaLabel={t("scenePanel.lookActions")}
            buttonLabel={t("scenePanel.lookSwitcher", { section: lookSectionLabel })}
            categoryLabel={t("scenePanel.sectionLabel")}
            menuId="compact-look-section-menu"
            onSelect={selectLookSection}
            onToggle={() => setCompactMenu((menu) => menu === "look" ? null : "look")}
            open={compactMenu === "look"}
            options={lookSectionOptions}
            value={lookSection}
          />
        )}
      </div>
      {workspaceContext === EDITOR_WORKSPACE_CONTEXTS.SCENE && (
        <div className="v2-panel-context-actions">
          <span className="v2-panel-context-actions__label">{t("scenePanel.sceneContent")}</span>
          <div role="group" aria-label={t("scenePanel.sceneActions")}>
            {sceneSurfaceOptions.map(({ id: panel, label }) => {
              const navigationDisabled = !canChangePanel(panel);
              return (
                <button
                  key={panel}
                  type="button"
                  className={tab === panel ? "is-active" : ""}
                  disabled={navigationDisabled}
                  title={navigationDisabled ? t("scenePanel.finishOrCancelUpload") : undefined}
                  onClick={() => selectSceneSurface(panel)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {workspaceContext === EDITOR_WORKSPACE_CONTEXTS.LOOK && (
        <div className="v2-panel-context-actions">
          <span className="v2-panel-context-actions__label">{t("scenePanel.lookContent")}</span>
          <div role="tablist" aria-label={t("scenePanel.lookActions")}>
            {lookSectionOptions.map(({ id, label }) => (
              <button
                key={id}
                id={`v2-look-section-tab-${id}`}
                type="button"
                role="tab"
                className={lookSection === id ? "is-active" : ""}
                aria-controls="v2-look-section-panel"
                aria-selected={lookSection === id}
                tabIndex={lookSection === id ? 0 : -1}
                onClick={() => selectLookSection(id)}
                onKeyDown={handlePanelTabKeyDown}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div id="v2-panel-content" className="v2-panel-content" role="tabpanel" aria-label={workspaceLabel} aria-labelledby={`v2-workspace-tab-${workspaceContext}`}>
      {tab === "lighting" ? (
        <LightingPanel
          activeSection={lookSection}
          ceilingLights={ceilingLights}
          localLights={localLights}
          canAutoDistribute={canAutoDistribute}
          environmentConfig={environmentConfig}
          exteriorConfig={exteriorConfig}
          environments={environments}
          isLegacyLighting={isLegacyLighting}
          lightingConfig={lightingConfig}
          qualityPreviewTier={qualityPreviewTier}
          resolvedQualityTier={resolvedQualityTier}
          previewModernLighting={previewModernLighting}
          roomConfig={roomConfig}
          onRoom={onRoom}
          selectedLightId={selectedLightId}
          onLighting={onLighting}
          onQualityPreviewTierChange={onQualityPreviewTierChange}
          onApplyModernLighting={onApplyModernLighting}
          onAttachAllToCeiling={onAttachAllToCeiling}
          onCancelModernLightingPreview={onCancelModernLightingPreview}
          onPreviewModernLighting={onPreviewModernLighting}
          onAddLight={onAddLight}
          onSelectLight={onSelectLight}
          onSelectLocalLight={onSelectLocalLight}
          onUpdateLight={onUpdateLight}
          onRemoveLight={onRemoveLight}
          onDuplicateLight={onDuplicateLight}
          onAddLocalLight={onAddLocalLight}
          onUpdateLocalLight={onUpdateLocalLight}
          onRemoveLocalLight={onRemoveLocalLight}
          onDuplicateLocalLight={onDuplicateLocalLight}
          onEnvironment={onEnvironment}
          onExterior={onExterior}
          onApplyLookPreset={onApplyLookPreset}
          onAutoDistribute={onAutoDistribute}
          onCancelAutoDistribute={onCancelAutoDistribute}
          onPreviewAutoDistribute={onPreviewAutoDistribute}
          distributionPreviewActive={distributionPreviewActive}
          onPlaceOnSurface={onPlaceOnSurface}
          placingOnSurface={placingOnSurface}
        />
      ) : tab === "waypoints" ? (
        <WaypointsPanel
          analysis={navigationAnalysis}
          navigation={navigation}
          roomConfig={roomConfig}
          spaceType={spaceType}
          placing={placingWaypoint}
          selectedWaypointId={selectedWaypointId}
          onArmPlacement={onArmWaypointPlacement}
          onCancelPlacement={onCancelWaypointPlacement}
          onEyeHeight={onEyeHeight}
          onSelect={onSelectWaypoint}
          onHover={onHoverWaypoint}
          onPreviewFromSpawn={onPreviewFromSpawn}
          onRoom={onRoom}
          onSetMode={onSetNavigationMode}
          onSetSpawnFromCamera={onSetSpawnFromCamera}
          onSpawn={onSpawn}
        />
      ) : tab === "media" ? (
        <ThumbnailPanel
          assets={imageAssets}
          gallery={gallery}
          thumbnailAssetId={thumbnailAssetId}
          onClearThumbnailAsset={onClearThumbnailAsset}
          onCaptureThumbnail={onCaptureThumbnail}
        />
      ) : tab === "scene" ? (
        <div className="v2-outliner">
          <button
            type="button"
            className={`v2-tree-root${selectedPlacementId == null ? " selected" : ""}`}
            onClick={() => onSelect(null)}
          >
            <Box size={15} />
            <span>
              <strong>{t("scenePanel.showroom")}</strong>
              <small>{t("scenePanel.generalSettings")}</small>
            </span>
          </button>
          <div className="v2-tree-heading"><span>{t("scenePanel.placementsCount", { count: placements.length })}</span></div>
          {showSearch && (
            <div className="v2-panel-search-row">
              <label className="v2-panel-search">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  name="placement-search"
                  aria-label={t("scenePanel.searchPlacements")}
                  placeholder={t("scenePanel.searchPlacementsPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <select
                className="v2-panel-filter"
                name="placement-filter"
                aria-label={t("scenePanel.filterPlacements")}
                value={placementFilter}
                onChange={(event) => setPlacementFilter(event.target.value)}
              >
                <option value="all">{t("scenePanel.all")}</option>
                <option value="product">{t("scenePanel.products")}</option>
                <option value="decoration">{t("scenePanel.decorations")}</option>
                <option value="locked">{t("scenePanel.locked")}</option>
                <option value="hidden">{t("scenePanel.hidden")}</option>
              </select>
            </div>
          )}
          {filteredPlacements.map((placement) => {
            const placementPreviewUrl = assetPreviewById.get(placement.assetId) ?? null;
            return (
            <div key={placement.id} className={`v2-tree-row${selectedPlacementIds.includes(placement.id) ? " selected" : ""}${placement.editorLocked ? " v2-tree-row--locked" : ""}`}>
              <span className="v2-tree-select-group">
                <button
                  type="button"
                  className="v2-tree-thumb-btn"
                  disabled={!placementPreviewUrl}
                  onClick={() => setLightboxSrc(placementPreviewUrl)}
                  aria-label={t("mediaPanel.viewLarge")}
                >
                  <AssetPreviewThumb url={placementPreviewUrl} />
                </button>
                <button type="button" className="v2-tree-select" onClick={(event) => onSelect(placement.id, event)}>
                  <span className="v2-tree-select-info">
                    <span className="v2-tree-label" title={placement.instanceLabel || placement.asset?.key}>
                      {placement.instanceLabel || placement.asset?.key}
                    </span>
                    <span className="v2-tree-meta">
                      {placement.asset?.kind === "IMAGE"
                        ? <span className="v2-placement-badge v2-placement-badge--background"><Image size={10} /> {t("scenePanel.image")}</span>
                        : placement.isInteractive === false
                        ? <span className="v2-placement-badge v2-placement-badge--background"><Image size={10} /> {t("scenePanel.decoration")}</span>
                        : <span className={`v2-placement-badge ${placement.linkedProductId ? "v2-placement-badge--interactive" : "v2-placement-badge--warn"}`}><Package size={10} /> {placement.linkedProductId ? t("scenePanel.product") : t("scenePanel.noProduct")}</span>}
                      {placement.editorLocked && <span className="v2-placement-badge v2-placement-badge--lock"><Lock size={10} /> {t("scenePanel.lockedBadge")}</span>}
                    </span>
                  </span>
                </button>
              </span>
              <button
                type="button"
                aria-label={placement.visible === false ? t("scenePanel.showPlacement") : t("scenePanel.hidePlacement")}
                title={placement.visible === false ? t("scenePanel.hiddenFromVisitors") : t("scenePanel.visibleToVisitors")}
                onClick={() => onToggleVisible(placement.id, placement.visible === false)}
              >
                {placement.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                aria-label={placement.editorLocked ? t("scenePanel.unlockPlacement") : t("scenePanel.lockPlacement")}
                title={placement.editorLocked ? t("scenePanel.unlockPlacement") : t("scenePanel.lockPlacement")}
                onClick={() => onToggleLock(placement.id, !placement.editorLocked)}
              >
                {placement.editorLocked ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
              <PlacementActionMenu
                placementLabel={placement.instanceLabel || placement.asset?.key || t("scenePanel.placementFallback")}
                onDuplicate={() => onDuplicate(placement.id)}
                onRemove={() => onRemove(placement.id)}
              />
            </div>
            );
          })}
          {selectedPlacementIds.length >= 2 && (
            <div className="v2-panel-msg v2-batch-layout" aria-label={t("scenePanel.batchLayout")}>
              <strong>{t("scenePanel.selectedCount", { count: selectedPlacementIds.length })}</strong>
              <div className="v2-batch-layout__buttons">
                <button type="button" className="v2-toolbar-btn" onClick={() => onBatchLayout("align", "x")}>{t("scenePanel.alignX")}</button>
                <button type="button" className="v2-toolbar-btn" onClick={() => onBatchLayout("align", "z")}>{t("scenePanel.alignZ")}</button>
                <button type="button" className="v2-toolbar-btn" disabled={selectedPlacementIds.length < 3} onClick={() => onBatchLayout("distribute", "x")}>{t("scenePanel.distributeX")}</button>
                <button type="button" className="v2-toolbar-btn" disabled={selectedPlacementIds.length < 3} onClick={() => onBatchLayout("distribute", "z")}>{t("scenePanel.distributeZ")}</button>
              </div>
            </div>
          )}
          {placements.length === 0 && (
            <div className="v2-panel-empty">
              <Box size={20} />
              <strong>{t("scenePanel.noPlacementsYet")}</strong>
              <span>{t("scenePanel.addAssetHint")}</span>
              <button type="button" className="v2-toolbar-btn" onClick={() => requestTabChange("assets")}>
                <Plus size={13} /> {t("canvasToolbar.browseAssets")}
              </button>
            </div>
          )}
          {placements.length > 0 && filteredPlacements.length === 0 && (
            <p className="v2-panel-msg">
              {query ? t("scenePanel.noPlacementsMatchQuery", { query }) : t("scenePanel.noPlacementsMatchFilter")}
            </p>
          )}
        </div>
      ) : (
        <AssetPickerShell
          open
          title={t("scenePanel.assetsTab")}
          onClose={() => onTabChange("scene")}
        >
          <div className="v2-asset-picker-content">
          <ShowroomAssetUpload
            adminApiKey={adminApiKey}
            onBusyChange={setAssetUploadBusy}
            onUploaded={(asset) => {
              onAssetsChange((current) => upsertAsset(current, asset));
              assetQuery?.upsert(asset);
              onAddAsset(asset);
              onTabChange("scene");
            }}
          />
          {showSearch && (
            <div className="v2-panel-search-row">
              <label className="v2-panel-search">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  name="asset-search"
                  aria-label={t("scenePanel.searchAssets")}
                  placeholder={t("scenePanel.searchAssetsPlaceholder")}
                  value={assetSearch}
                  onChange={(event) => {
                    setAssetSearch(event.target.value);
                    assetQuery?.setQuery(event.target.value);
                  }}
                />
              </label>
              <select
                className="v2-panel-filter"
                name="asset-filter"
                aria-label={t("scenePanel.filterAssets")}
                value={assetFilter}
                onChange={(event) => setAssetFilter(event.target.value)}
              >
                <option value="all">{t("scenePanel.all")}</option>
                <option value="model">{t("scenePanel.model")}</option>
                <option value="image">{t("scenePanel.image")}</option>
                <option value="used">{t("scenePanel.usedInScene")}</option>
                <option value="unused">{t("scenePanel.notUsed")}</option>
                <option value="preview">{t("scenePanel.withPreview")}</option>
                <option value="no-preview">{t("scenePanel.noPreview")}</option>
              </select>
            </div>
          )}
          <ul className="v2-product-list">
            {assetQuery && !assetLoading && !assetError && (
              <li className="v2-panel-query-summary">
                <PanelMeta label={t("inspector.results")} value={t("scenePanel.assetResultCount", { shown: libraryAssets.length, total: assetTotal })} />
              </li>
            )}
            {assetLoading && libraryAssets.length === 0 && (
              <li className="v2-panel-msg" role="status">{t("scenePanel.loadingAssets")}</li>
            )}
            {assetError && (
              <li className="v2-panel-msg v2-panel-msg--error" role="alert">
                <span>{t("scenePanel.assetsLoadFailed")}</span>
                <button type="button" className="v2-toolbar-btn" onClick={() => assetQuery.retry()}>{t("scenePanel.retryAssets")}</button>
              </li>
            )}
            {filteredAssets.map((asset) => (
              <li key={asset.id} className="v2-library-item">
                <button
                  type="button"
                  className="v2-tree-thumb-btn"
                  disabled={!assetPreviewById.get(asset.id)}
                  onClick={() => setLightboxSrc(assetPreviewById.get(asset.id) ?? null)}
                  aria-label={t("mediaPanel.viewLarge")}
                >
                  <AssetPreviewThumb url={assetPreviewById.get(asset.id) ?? null} />
                </button>
                <div className="v2-library-meta">
                  <strong title={asset.metadata?.name || asset.key}>{asset.metadata?.name || asset.key?.split("/").at(-1)}</strong>
                  <span className="v2-library-badges">
                    <span className="v2-placement-badge v2-placement-badge--background">
                      {asset.kind === "IMAGE" ? <Image size={10} /> : <Box size={10} />} {asset.kind === "IMAGE" ? t("scenePanel.image") : t("scenePanel.model")}
                    </span>
                    {asset.status === "READY" || asset.status === "LOCAL" ? (
                      <PanelMeta label={t("inspector.status")} value={assetStatusPresentation(t, asset.status)} />
                    ) : (
                      <PanelStatus tone="warning">{t("inspector.status")}: {assetStatusPresentation(t, asset.status)}</PanelStatus>
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  className="v2-toolbar-btn v2-toolbar-btn--primary"
                  disabled={!canChangePanel("scene")}
                  onClick={() => {
                    if (!requestTabChange("scene")) return;
                    onAddAsset(asset);
                  }}
                  aria-label={asset.kind === "IMAGE" ? t("scenePanel.addImage") : t("scenePanel.add")}
                  title={asset.kind === "IMAGE" ? t("scenePanel.addImage") : t("scenePanel.add")}
                >
                  {asset.kind === "IMAGE" ? <ImagePlus size={14} /> : <Plus size={14} />}
                </button>
              </li>
            ))}
            {!assetLoading && !assetError && libraryAssets.length > 0 && filteredAssets.length === 0 && (
              <li key="asset-empty-filtered" className="v2-panel-msg">
                {assetSearch ? t("scenePanel.noAssetsMatchQuery", { query: assetSearch }) : t("scenePanel.noAssetsMatchFilter")}
              </li>
            )}
            {!assetLoading && !assetError && libraryAssets.length === 0 && <li key="asset-empty-all" className="v2-panel-msg">{assetSearch ? t("scenePanel.noAssetsMatchQuery", { query: assetSearch }) : t("scenePanel.noReadyAssetsFound")}</li>}
            {canLoadMoreModels && (
              <li className="v2-panel-load-more">
                <button type="button" className="v2-toolbar-btn" onClick={() => assetQuery.loadMore("MODEL")} disabled={assetQuery.model.loading}>
                  {t("scenePanel.loadMoreModels")}
                </button>
              </li>
            )}
            {canLoadMoreImages && (
              <li className="v2-panel-load-more">
                <button type="button" className="v2-toolbar-btn" onClick={() => assetQuery.loadMore("IMAGE")} disabled={assetQuery.image.loading}>
                  {t("scenePanel.loadMoreImages")}
                </button>
              </li>
          )}
          </ul>
          </div>
        </AssetPickerShell>
      )}
      </div>
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
    </div>
  );
});

function CompactSwitcher({ ariaLabel, buttonLabel, categoryLabel, menuId, onSelect, onToggle, open, options, value, disabled = false, disabledTitle }) {
  const currentOption = options.find((option) => option.id === value);
  return (
    <div className="v2-compact-switcher">
      <button
        type="button"
        aria-controls={menuId}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={buttonLabel}
        className="v2-compact-switcher__trigger"
        disabled={disabled}
        title={disabled ? disabledTitle : undefined}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            onToggle();
          }
        }}
      >
        <span className="v2-compact-switcher__value">
          <small>{categoryLabel}</small>
          <strong>{currentOption?.label}</strong>
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <div id={menuId} className="v2-compact-switcher__menu" role="menu" aria-label={ariaLabel}>
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitem"
              aria-current={option.id === value ? "true" : undefined}
              className={option.id === value ? "is-active" : ""}
              onClick={() => onSelect(option.id)}
            >
              <span>{option.label}</span>
              {option.id === value && <Check size={14} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function assetStatusPresentation(t, status) {
  if (status === "READY") return t("scenePanel.assetStatus.ready");
  if (status === "LOCAL") return t("scenePanel.assetStatus.local");
  if (status === "PROCESSING" || status === "PENDING" || status === "UPLOADING") return t("scenePanel.assetStatus.processing");
  return t("scenePanel.assetStatus.failed");
}

function handlePanelTabKeyDown(event) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = [...event.currentTarget.parentElement.querySelectorAll('[role="tab"]:not(:disabled)')];
  if (tabs.length === 0) return;
  event.preventDefault();
  const enabledIndex = Math.max(0, tabs.indexOf(event.currentTarget));
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? tabs.length - 1
      : event.key === "ArrowRight"
        ? (enabledIndex + 1) % tabs.length
        : (enabledIndex - 1 + tabs.length) % tabs.length;
  tabs[nextIndex].focus();
  tabs[nextIndex].click();
}

function ThumbnailPanel({ assets, gallery, thumbnailAssetId, onClearThumbnailAsset, onCaptureThumbnail }) {
  const { t } = useTranslation("showroomEditor");
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const galleryItems = useMemo(() => normalizeGallery(gallery), [gallery]);
  const selectedAsset = assets.find((asset) => asset.id === thumbnailAssetId) ?? null;
  const selectedGalleryItem = galleryItems.find((item) => item.assetId === thumbnailAssetId) ?? null;
  const selectedPreviewUrl = selectedAsset?.publicUrl ?? selectedGalleryItem?.url ?? null;

  return (
    <div className="v2-media-panel">
      <section className="v2-thumbnail-panel">
        <div className="v2-thumbnail-panel__head">
          <div>
            <strong>{t("mediaPanel.thumbnailTitle")}</strong>
            {!thumbnailAssetId && <small>{t("thumbnailPanel.empty")}</small>}
          </div>
        </div>
        <button
          type="button"
          className={`v2-thumbnail-panel__preview${selectedPreviewUrl ? " is-clickable" : " is-empty"}`}
          disabled={!selectedPreviewUrl}
          onClick={() => setLightboxSrc(selectedPreviewUrl)}
          aria-label={selectedPreviewUrl ? t("mediaPanel.viewLarge") : undefined}
        >
          {selectedPreviewUrl ? <img src={selectedPreviewUrl} alt="" /> : <Image size={18} />}
          {!selectedPreviewUrl && <span>{t("thumbnailPanel.previewFallback")}</span>}
        </button>
        <div className="v2-thumbnail-panel__actions">
          <button type="button" className="v2-toolbar-btn" onClick={onCaptureThumbnail}>
            <Camera size={13} /> {t("thumbnailPanel.capture")}
          </button>
          <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger" disabled={!thumbnailAssetId} onClick={onClearThumbnailAsset}>
            <Trash2 size={13} /> {t("thumbnailPanel.clear")}
          </button>
        </div>
      </section>
      <div className="v2-media-hint" role="note">
        <Image size={14} />
        <span>{t("mediaPanel.libraryMovedHint")}</span>
      </div>
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
    </div>
  );
}
