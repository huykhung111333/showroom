import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, RefreshCw } from "lucide-react";
import { InfoHint } from "../AdminCommon";
import { resolvePlacementRoleState } from "../../showroom-v2/placementRole";
import { normalizeNavigationConfig } from "../../showroom-v2/waypointNavigation";
import { getMovementBounds } from "../../showroom-v2/roomGeometry";
import { formatVectorSummary, MIN_PLACEMENT_SCALE, vec3OrDefault } from "../showroomEditorHelpers";
import { Field, InspectorSection, LockedTransformSummary, VectorField } from "./InspectorFields";
import { ShowroomInspector } from "./ShowroomInspector";
import { LightInspector } from "./LightInspector";
import { WaypointInspector } from "./WaypointInspector";

/**
 * X3 (MAINT-001): the editor's right inspector switcher — routes to
 * LightInspector / ShowroomInspector / WaypointInspector, or renders the
 * selected placement's own identity/product-link/transform/bounds panel
 * directly — extracted verbatim out of ShowroomEditorPage.jsx, no behavior
 * change, just moved. See tasks/plan.md Phase 6 for the full X3 sequencing
 * notes; this was the last of the ~35 already-in-file sub-components to
 * move, per that section's own sequencing ("inspector composition last,
 * since it already touches the most existing sub-components").
 */
export const Inspector = memo(function Inspector({
  config,
  ceilingLights = [],
  light,
  placement,
  waypoint,
  linkedProducts,
  productsLoading,
  checklist,
  checklistLoading,
  environments = [],
  onConfig,
  onEnvironment,
  onExterior,
  onRoom,
  onUpdateCeilingLight,
  onRemoveCeilingLight,
  onAttachLightToCeiling,
  onCenterLightInView,
  onAimLightAtSelectedProduct,
  onPlacement,
  onWaypoint,
  onSetEntryWaypoint,
  onConnectWaypoints,
  onDisconnectWaypoints,
  onRemoveWaypoint,
  getWaypointReferences,
  onSelectWaypoint,
  onPreviewFromWaypoint,
  onUnlockPlacement,
  onPlaceOnFloor,
  onCreateProduct,
  onChecklistIssue,
  onRefreshProducts,
  canPlaceOnFloor,
  canAimLightAtSelectedProduct,
  autoBounds,
  showroomId,
  adminApiKey,
  draftVersion,
  isDirty,
  onRestoreDraftRevision,
}) {
  const { t } = useTranslation("showroomEditor");
  const [openSections, setOpenSections] = useState({
    identity: true,
    product: true,
    transform: true,
  });

  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }

  const roomSummary = config.spaceType === "BOUNDED_ROOM"
    ? t("inspector.boundedRoomSummary", { width: config.roomConfig?.width ?? 12, depth: config.roomConfig?.depth ?? 12 })
    : t("inspector.infiniteStudioSummary", { radius: config.roomConfig?.visitorRadius ?? 50 });
  const placementLocked = Boolean(placement?.editorLocked);
  const placementRole = resolvePlacementRoleState(placement, { locked: placementLocked });
  const isImagePlacement = placementRole.isImagePlacement;
  const roleSummary = t(`inspector.role.${placementRole.summaryKey}`);
  const navigation = normalizeNavigationConfig(config.roomConfig?.navigation);
  const environmentConfig = config.environmentConfig ?? {};
  const selectedEnvironment = environments.find((environment) => environment.id === environmentConfig.id) ?? null;
  const movementBounds = getMovementBounds(config.spaceType, config.roomConfig, true);
  const lightOutsideBounds = Boolean(
    light
    && movementBounds
    && (
      light.position[0] < movementBounds.minX
      || light.position[0] > movementBounds.maxX
      || light.position[2] < movementBounds.minZ
      || light.position[2] > movementBounds.maxZ
    )
  );
  const environmentSummary = environmentConfig.id
    ? selectedEnvironment?.name ?? t("inspector.environmentMissing", { name: environmentConfig.name ?? environmentConfig.id })
    : t("inspector.noHdr");
  if (light) {
    return (
      <div className="v2-panel">
        <h2 className="v2-inspector-title">{t("inspector.lightInspector")}</h2>
        <LightInspector
          canAimAtSelectedProduct={canAimLightAtSelectedProduct}
          light={light}
          outsideRoomBounds={lightOutsideBounds}
          shadowBudgetUsed={ceilingLights.filter((item) => item.type === "spot" && item.castShadow === true).length}
          onAimAtSelectedProduct={() => onAimLightAtSelectedProduct(light.id)}
          onAttachToCeiling={() => onAttachLightToCeiling(light.id)}
          onCenterInView={() => onCenterLightInView(light.id)}
          onRemove={() => onRemoveCeilingLight(light.id)}
          onUpdate={(patch) => onUpdateCeilingLight(light.id, patch)}
        />
      </div>
    );
  }

  if (!waypoint && !placement) {
    return (
      <div className="v2-panel">
        <h2 className="v2-inspector-title">{t("inspector.showroomInspector")}</h2>
        <ShowroomInspector
          checklist={checklist}
          checklistLoading={checklistLoading}
          config={config}
          environmentConfig={environmentConfig}
          environmentSummary={environmentSummary}
          environments={environments}
          onConfig={onConfig}
          onEnvironment={onEnvironment}
          onExterior={onExterior}
          onChecklistIssue={onChecklistIssue}
          onRoom={onRoom}
          roomSummary={roomSummary}
          selectedEnvironment={selectedEnvironment}
          showroomId={showroomId}
          adminApiKey={adminApiKey}
          draftVersion={draftVersion}
          isDirty={isDirty}
          onRestoreDraftRevision={onRestoreDraftRevision}
        />
      </div>
    );
  }

  return (
    <div className="v2-panel">
      <h2 className="v2-inspector-title">
        {waypoint ? t("inspector.waypointInspector") : placement?.instanceLabel || t("inspector.placementInspector")}
      </h2>
      {waypoint ? (
        <WaypointInspector
          allWaypoints={navigation.waypoints}
          getReferences={getWaypointReferences}
          onConnect={onConnectWaypoints}
          onDisconnect={onDisconnectWaypoints}
          onPreview={onPreviewFromWaypoint}
          onRemove={onRemoveWaypoint}
          onSelect={onSelectWaypoint}
          onSetEntry={onSetEntryWaypoint}
          onUpdate={onWaypoint}
          waypoint={waypoint}
        />
      ) : (
        <>
          <InspectorSection
            id="identity"
            title={t("inspector.identityAndRole")}
            summary={roleSummary}
            open={openSections.identity}
            onToggle={toggleSection}
          >
            <Field label={t("inspector.label")} value={placement.instanceLabel ?? ""} disabled={placementLocked} onChange={(instanceLabel) => onPlacement({ instanceLabel })} />
            <label className="v2-prop-group">
              <span>
                {t("inspector.placementRole")}
                <InfoHint text={isImagePlacement
                  ? t("inspector.imagePlacementRoleHint")
                  : t("inspector.placementRoleHint")} />
              </span>
              <select
                value={placementRole.value}
                disabled={placementRole.disabled}
                onChange={(event) => {
                  const role = event.target.value;
                  if (role === "ROOM_SHELL") {
                    onPlacement({ isRoomShell: true, isInteractive: false, linkedProductId: null });
                    onRoom({ floorVisible: false, wallsVisible: false });
                    return;
                  }
                  const decoration = role === "DECORATION";
                  onPlacement(decoration
                    ? { isRoomShell: false, isInteractive: false, linkedProductId: null }
                    : { isRoomShell: false, isInteractive: true });
                }}
              >
                <option value="PRODUCT">{t("inspector.productModal")}</option>
                <option value="DECORATION">{t("inspector.decorationOnly")}</option>
                {placementRole.canBeRoomShell && <option value="ROOM_SHELL">{t("inspector.role.roomShell")}</option>}
              </select>
            </label>
          </InspectorSection>
          {placement.isInteractive !== false && (
            <InspectorSection
              id="product"
              title={t("inspector.productLink")}
              summary={placement.linkedProductId ? t("inspector.linked") : t("inspector.noProductLinked")}
              tone={placement.linkedProductId ? "success" : "warning"}
              open={openSections.product}
              onToggle={toggleSection}
            >
              <div className="v2-product-link-row">
                <label className="v2-prop-group">
                  <span>{t("inspector.productModal")}</span>
                  <select value={placement.linkedProductId ?? ""} disabled={placementLocked} onChange={(event) => onPlacement({ linkedProductId: event.target.value || null })}>
                    <option value="">{t("inspector.noModal")}</option>
                    {linkedProducts.map((product) => (
                      <option key={product.id} value={product.id}>{product.name}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="v2-icon-btn"
                  aria-label={t("inspector.refreshPublishedProducts")}
                  title={t("inspector.refreshPublishedProducts")}
                  disabled={productsLoading || placementLocked}
                  onClick={onRefreshProducts}
                >
                  <RefreshCw size={14} className={productsLoading ? "v2-spin" : ""} />
                </button>
              </div>
              {linkedProducts.length === 0 && (
                <div className="v2-panel-msg">
                  <p>{t("inspector.noPublishedProductUsesModel")}</p>
                  <button type="button" className="v2-toolbar-btn" disabled={placementLocked} onClick={onCreateProduct}>
                    <Plus size={13} /> {t("inspector.createProductFromAsset")}
                  </button>
                </div>
              )}
            </InspectorSection>
          )}
          {placement.editorLocked ? (
            <LockedTransformSummary placement={placement} onUnlock={onUnlockPlacement} />
          ) : (
            <InspectorSection
              id="transform"
              title={t("inspector.transform")}
              summary={t("inspector.posSummary", { position: formatVectorSummary(placement.position) })}
              open={openSections.transform}
              onToggle={toggleSection}
            >
              <VectorField
                label={t("inspector.position")}
                value={placement.position}
                onChange={(position) => onPlacement({ position })}
                hint={t("inspector.positionHint")}
              />
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canPlaceOnFloor} onClick={onPlaceOnFloor}>
                {t("inspector.placeOnFloor")}
              </button>
              <VectorField
                label={t("inspector.rotation")}
                value={placement.rotation}
                step={0.05}
                onChange={(rotation) => onPlacement({ rotation })}
                hint={t("inspector.rotationHint")}
              />
              <VectorField
                label={t("inspector.scale")}
                value={placement.scale}
                step={0.05}
                min={MIN_PLACEMENT_SCALE}
                onChange={(scale) => onPlacement({ scale })}
                hint={t("inspector.scaleHint")}
                validationMessage={t("inspector.scaleError", { min: MIN_PLACEMENT_SCALE })}
              />
            </InspectorSection>
          )}
          {!placement.editorLocked && (
            <InspectorSection
              id="bounds"
              title={t("inspector.boundingBox")}
              summary={placement.overrides?.boundsOverride ? t("inspector.custom") : t("inspector.auto")}
              open={openSections.bounds}
              onToggle={toggleSection}
            >
              <label className="v2-toggle v2-toggle--compact">
                <input
                  type="checkbox"
                  checked={Boolean(placement.overrides?.boundsOverride)}
                  onChange={(event) => {
                    const boundsOverride = event.target.checked
                      ? {
                          center: vec3OrDefault(autoBounds?.center, [0, 0.9, 0]),
                          size: vec3OrDefault(autoBounds?.size, [1.2, 1.8, 1.2]),
                        }
                      : null;
                    onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride } });
                  }}
                />
                {t("inspector.customBoundingBox")}
                <InfoHint text={t("inspector.customBoundingBoxHint")} />
              </label>
              {placement.overrides?.boundsOverride && (
                <>
                  <VectorField
                    label={t("inspector.center")}
                    value={placement.overrides.boundsOverride.center}
                    step={0.05}
                    onChange={(center) => onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride: { ...placement.overrides.boundsOverride, center } } })}
                    hint={t("inspector.centerHint")}
                  />
                  <VectorField
                    label={t("inspector.size")}
                    value={placement.overrides.boundsOverride.size}
                    step={0.05}
                    onChange={(size) => onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride: { ...placement.overrides.boundsOverride, size } } })}
                    hint={t("inspector.sizeHint")}
                  />
                </>
              )}
            </InspectorSection>
          )}
        </>
      )}
    </div>
  );
});
