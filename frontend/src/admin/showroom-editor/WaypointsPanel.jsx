import { AlertTriangle, Camera, ChevronDown, Eye, MapPin, Navigation, Plus, Star } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InfoHint } from "../AdminCommon";
import {
  MAX_EYE_HEIGHT,
  MAX_LOOK_SENSITIVITY,
  MAX_WALK_SPEED,
  MIN_EYE_HEIGHT,
  MIN_LOOK_SENSITIVITY,
  MIN_WALK_SPEED,
  directionToYawDegrees,
  getEyeHeight,
  getLookSensitivity,
  getSpawnPoint,
  getWalkSpeed,
  yawDegreesToDirection,
} from "../../showroom-v2/roomGeometry";
import { MARKER_APPEARANCE_PRESETS, WAYPOINT_MARKER_SHAPES, getMarkerAppearancePreset } from "../../showroom-v2/waypointNavigation";
import { PanelNotice } from "./InspectorFields";

export function WaypointsPanel({
  analysis,
  navigation,
  onArmPlacement,
  onCancelPlacement,
  onEyeHeight,
  onHover,
  onPreviewFromSpawn,
  onRoom,
  onSelect,
  onSetMode,
  onSetSpawnFromCamera,
  onSpawn,
  placing,
  roomConfig,
  selectedWaypointId,
  spaceType,
}) {
  const { t } = useTranslation("showroomEditor");
  const waypoints = navigation?.waypoints ?? [];
  const active = navigation?.mode === "guided_waypoints";
  const unreachableIds = new Set(analysis?.unreachableIds ?? []);
  const invalidFromIds = new Set((analysis?.invalidEdges ?? []).map((edge) => edge.fromId));
  const outOfBoundsIds = new Set(analysis?.outOfBoundsIds ?? []);
  const issueCount = analysis?.issueCount ?? 0;

  function warningReasons(waypointId) {
    const reasons = [];
    if (unreachableIds.has(waypointId)) reasons.push(t("waypoints.notReachableFromEntry"));
    if (invalidFromIds.has(waypointId)) reasons.push(t("waypoints.connectsToMissingWaypoint"));
    if (outOfBoundsIds.has(waypointId)) reasons.push(t("waypoints.outsideWalkableArea"));
    return reasons;
  }

  return (
    <div className="v2-outliner">
      <div className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>
            {t("waypoints.navigationMode")}
            <InfoHint text={t("waypoints.navigationModeHint")} />
          </span>
        </div>
        <div className="v2-navigation-mode-switch" role="group" aria-label={t("waypoints.visitorNavigationMode")}>
          <button
            type="button"
            className={!active ? "is-active" : ""}
            onClick={() => onSetMode("free_roam")}
          >
            {t("waypoints.freeRoam")}
          </button>
          <button
            type="button"
            className={active ? "is-active" : ""}
            onClick={() => onSetMode("guided_waypoints")}
          >
            {t("waypoints.guidedWaypoints")}
          </button>
        </div>
      </div>

      {spaceType !== "BOUNDED_ROOM" && (
        <section className="v2-lp-section" aria-labelledby="visitor-area-heading">
          <div className="v2-lp-section-header">
            <span id="visitor-area-heading">
              {t("waypoints.visitorArea")}
              <InfoHint text={t("showroomInspector.visitorAreaShapeHint")} />
            </span>
          </div>
          <div className="v2-navigation-field-grid v2-navigation-field-grid--single">
            <NavNumberField
              label={t("showroomInspector.visitorRadius")}
              value={roomConfig?.visitorRadius ?? 50}
              min={0.5}
              step={0.5}
              onChange={(visitorRadius) => onRoom({ visitorRadius })}
              hint={t("showroomInspector.visitorRadiusHint")}
            />
          </div>
          <label className="v2-prop-group v2-visitor-area-shape">
            <span>{t("showroomInspector.visitorAreaShape")}</span>
            <select
              name="visitor-area-shape"
              value={roomConfig?.visitorShape ?? "square"}
              onChange={(event) => onRoom({ visitorShape: event.target.value })}
            >
              <option value="square">{t("showroomInspector.square")}</option>
              <option value="circle">{t("showroomInspector.circle")}</option>
            </select>
          </label>
        </section>
      )}

      {active ? (
        <>
          {!analysis?.entryWaypoint && (
            <PanelNotice tone="error">
              {t("waypoints.setEntryWaypointWarning")}
            </PanelNotice>
          )}

          <div className="v2-navigation-summary-grid">
            <SummaryPill label={t("waypoints.waypointsLabel")} value={waypoints.length} />
            <SummaryPill label={t("waypoints.entry")} value={analysis?.entryWaypoint ? t("waypoints.set") : t("waypoints.missing")} tone={analysis?.entryWaypoint ? "ok" : "warn"} />
            <SummaryPill label={t("waypoints.reachable")} value={`${analysis?.reachableCount ?? 0}/${waypoints.length}`} tone={analysis?.unreachableIds?.length ? "warn" : "ok"} />
            <SummaryPill label={t("waypoints.issues")} value={issueCount} tone={issueCount > 0 ? "warn" : "ok"} />
          </div>

          {placing && (
            <div className="v2-panel-search-row">
              <PanelNotice className="v2-waypoint-placement-notice" tone="info">{t("waypoints.clickFloorToPlace")}</PanelNotice>
              <button type="button" className="v2-toolbar-btn" onClick={onCancelPlacement}>{t("waypoints.cancel")}</button>
            </div>
          )}

          <div className="v2-tree-heading v2-tree-heading--with-action">
            <span>{t("waypoints.waypointGraph")}</span>
            {!placing && (
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onArmPlacement}>
                <Plus size={13} /> {t("waypoints.add")}
              </button>
            )}
          </div>
          <div className="v2-navigation-waypoint-list">
            {waypoints.map((waypoint) => {
              const reasons = warningReasons(waypoint.id);
              const hasWarning = reasons.length > 0;
              return (
                <div
                  key={waypoint.id}
                  className={`v2-tree-row v2-tree-row--single-action${selectedWaypointId === waypoint.id ? " selected" : ""}${hasWarning ? " has-warning" : ""}`}
                  onMouseEnter={() => onHover?.(waypoint.id)}
                  onMouseLeave={() => onHover?.(null)}
                >
                  <button type="button" className="v2-tree-select" onClick={() => onSelect(waypoint.id)}>
                    <span className="v2-tree-thumb v2-tree-thumb--empty" aria-hidden="true">
                      {waypoint.isEntry ? <Star size={14} fill="currentColor" /> : <MapPin size={14} />}
                    </span>
                    <span className="v2-tree-select-info">
                      <span className="v2-tree-label">{waypoint.label || t("waypoints.waypointLabel")}</span>
                      <span className="v2-tree-meta">
                        <span className="v2-placement-badge v2-placement-badge--background">
                          {t("waypoints.connectionsCount", { count: waypoint.connectsTo.length })}
                        </span>
                        {waypoint.isEntry && <span className="v2-placement-badge v2-placement-badge--interactive">{t("waypoints.entryBadge")}</span>}
                        {hasWarning && (
                          <span className="v2-placement-badge v2-placement-badge--warning" title={reasons.join("; ")}>
                            <AlertTriangle size={10} /> {t("waypoints.check")}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </div>
              );
            })}

            {waypoints.length === 0 && !placing && (
              <div className="v2-panel-empty">
                <Navigation size={20} />
                <strong>{t("waypoints.noWaypointsYet")}</strong>
                <span>{t("waypoints.addWaypointHint")}</span>
              </div>
            )}
          </div>
          <CollapsibleGroup title={t("waypoints.markerDisplay")} summary={t("waypoints.markerDisplaySummary")}>
            <MarkerDisplayControls navigation={navigation} onUpdate={(patch) => onRoom({ navigation: { ...navigation, ...patch } })} />
          </CollapsibleGroup>
        </>
      ) : (
        <FreeRoamSettings
          onEyeHeight={onEyeHeight}
          onPreviewFromSpawn={onPreviewFromSpawn}
          onRoom={onRoom}
          onSetSpawnFromCamera={onSetSpawnFromCamera}
          onSpawn={onSpawn}
          roomConfig={roomConfig}
        />
      )}
    </div>
  );
}

function CollapsibleGroup({ title, summary, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`v2-inspector-group${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="v2-inspector-group-header"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>
          <strong>{title}</strong>
          {summary && <small>{summary}</small>}
        </span>
        <ChevronDown size={15} />
      </button>
      {open && <div className="v2-inspector-group-body">{children}</div>}
    </section>
  );
}

function FreeRoamSettings({ onEyeHeight, onPreviewFromSpawn, onRoom, onSetSpawnFromCamera, onSpawn, roomConfig }) {
  const { t } = useTranslation("showroomEditor");
  const spawnPoint = getSpawnPoint(roomConfig);
  const facingYaw = directionToYawDegrees(spawnPoint.direction);
  const walkSpeed = getWalkSpeed(roomConfig);
  const eyeHeight = getEyeHeight(roomConfig);
  const lookSensitivity = getLookSensitivity(roomConfig);
  const collisionEnabled = roomConfig?.collisionDefault !== false;

  return (
    <>
      <div className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>{t("waypoints.spawnPoint")}</span>
        </div>
        <p className="v2-ceiling-empty">{t("waypoints.spawnPointHint")}</p>
        <div className="v2-navigation-field-grid">
          <NavNumberField
            label="X"
            value={spawnPoint.position[0]}
            onChange={(x) => onSpawn({ position: [x, 0, spawnPoint.position[2]] })}
          />
          <NavNumberField
            label="Z"
            value={spawnPoint.position[2]}
            onChange={(z) => onSpawn({ position: [spawnPoint.position[0], 0, z] })}
          />
          <NavNumberField
            label={t("waypoints.facing")}
            value={facingYaw}
            step={1}
            onChange={(yaw) => onSpawn({ direction: yawDegreesToDirection(yaw) })}
          />
        </div>
        <div className="v2-navigation-action-row">
          <button type="button" className="v2-toolbar-btn" onClick={onSetSpawnFromCamera}>
            <Camera size={13} /> {t("waypoints.setFromCamera")}
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={onPreviewFromSpawn}>
            <Eye size={13} /> {t("waypoints.preview")}
          </button>
        </div>
      </div>

      <div className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>{t("waypoints.movement")}</span>
        </div>
        <p className="v2-ceiling-empty">{t("waypoints.movementHint")}</p>
        <div className="v2-navigation-field-grid">
          <NavNumberField
            label={t("waypoints.walkSpeed")}
            value={walkSpeed}
            step={0.1}
            min={MIN_WALK_SPEED}
            max={MAX_WALK_SPEED}
            onChange={(value) => onRoom({ walkSpeed: clamp(value, MIN_WALK_SPEED, MAX_WALK_SPEED) })}
            hint={t("waypoints.walkSpeedHint")}
          />
          <NavNumberField
            label={t("waypoints.eyeHeight")}
            value={eyeHeight}
            step={0.05}
            min={MIN_EYE_HEIGHT}
            max={MAX_EYE_HEIGHT}
            onChange={onEyeHeight}
            hint={t("waypoints.eyeHeightHint")}
          />
          <NavNumberField
            label={t("waypoints.lookSpeed")}
            value={lookSensitivity}
            step={0.1}
            min={MIN_LOOK_SENSITIVITY}
            max={MAX_LOOK_SENSITIVITY}
            onChange={(value) => onRoom({ lookSensitivity: clamp(value, MIN_LOOK_SENSITIVITY, MAX_LOOK_SENSITIVITY) })}
            hint={t("waypoints.lookSpeedHint")}
          />
        </div>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={collisionEnabled}
            onChange={(event) => onRoom({ collisionDefault: event.target.checked })}
          />
          {t("waypoints.collisionByDefault")}
          <InfoHint text={t("waypoints.collisionByDefaultHint")} />
        </label>
      </div>
    </>
  );
}

function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, number));
}

function NavNumberField({ label, max, min, onChange, step = 0.1, value, hint }) {
  return (
    <label className="v2-navigation-number-control">
      <span>{label}{hint && <InfoHint text={hint} />}</span>
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number(value ?? 0)}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function SummaryPill({ label, tone = "neutral", value }) {
  return (
    <div className={`v2-navigation-summary-pill v2-navigation-summary-pill--${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MarkerDisplayControls({ navigation, onUpdate }) {
  const { t } = useTranslation("showroomEditor");
  const fadeEnabled = navigation.markerDistanceFadeEnabled === true;
  const activePreset = getMarkerAppearancePreset(navigation);

  function applyPreset(presetId) {
    const appearance = MARKER_APPEARANCE_PRESETS[presetId];
    if (appearance) onUpdate(appearance);
  }

  return (
    <div className="v2-navigation-display-settings">
      <label className="v2-prop-group">
        <span>{t("waypoints.markerPreset")}</span>
        <select
          value={activePreset ?? "custom"}
          onChange={(event) => applyPreset(event.target.value.toUpperCase())}
        >
          <option value="subtle">{t("waypoints.markerPresetSubtle")}</option>
          <option value="standard">{t("waypoints.markerPresetStandard")}</option>
          <option value="prominent">{t("waypoints.markerPresetProminent")}</option>
          {activePreset === null && <option value="custom">{t("waypoints.markerPresetCustom")}</option>}
        </select>
      </label>
      <div className="v2-toggle-row">
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={navigation.markerLabelsEnabled !== false}
            onChange={(event) => onUpdate({ markerLabelsEnabled: event.target.checked })}
          />
          {t("waypoints.markerLabels")}
        </label>
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={fadeEnabled}
            onChange={(event) => onUpdate({ markerDistanceFadeEnabled: event.target.checked })}
          />
          {t("waypoints.distanceFade")}
          <InfoHint text={t("waypoints.distanceFadeHint")} />
        </label>
      </div>
      {fadeEnabled && (
        <label className="v2-prop-group v2-toggle-subfield">
          <span>{t("waypoints.fadeRadius")}</span>
          <input
            type="number"
            min={1}
            step={1}
            value={Number(navigation.markerDistanceFadeRadius ?? 15)}
            onChange={(event) => onUpdate({ markerDistanceFadeRadius: Number(event.target.value) })}
          />
        </label>
      )}
      <label className="v2-prop-group">
        <span>
          {t("waypoints.occlusion")}
          <InfoHint text={t("waypoints.occlusionHint")} />
        </span>
        <select value={navigation.markerOcclusionBehavior ?? "always_visible"} onChange={(event) => onUpdate({ markerOcclusionBehavior: event.target.value })}>
          <option value="always_visible">{t("waypoints.alwaysVisible")}</option>
          <option value="hide_when_occluded">{t("waypoints.hideWhenBlocked")}</option>
        </select>
      </label>
      <label className="v2-prop-group">
        <span>{t("waypoints.markerShape")}</span>
        <select value={navigation.markerShape ?? WAYPOINT_MARKER_SHAPES.ORB} onChange={(event) => onUpdate({ markerShape: event.target.value })}>
          <option value={WAYPOINT_MARKER_SHAPES.ORB}>{t("waypoints.orb")}</option>
          <option value={WAYPOINT_MARKER_SHAPES.RING}>{t("waypoints.ring")}</option>
          <option value={WAYPOINT_MARKER_SHAPES.DIAMOND}>{t("waypoints.diamond")}</option>
        </select>
      </label>
      <label className="v2-prop-group">
        <span>{t("waypoints.markerColor")}</span>
        <input
          type="color"
          value={navigation.markerColor ?? "#facc15"}
          onChange={(event) => onUpdate({ markerColor: event.target.value })}
        />
      </label>
      <label className="v2-prop-group">
        <span>{t("waypoints.markerSize")}</span>
        <input
          type="number"
          min={0.5}
          max={2}
          step={0.1}
          value={Number(navigation.markerScale ?? 1)}
          onChange={(event) => onUpdate({ markerScale: clamp(Number(event.target.value), 0.5, 2) })}
        />
      </label>
      <label className="v2-prop-group">
        <span>{t("waypoints.markerOpacity")}</span>
        <input
          type="number"
          min={0.1}
          max={1}
          step={0.05}
          value={Number(navigation.markerOpacity ?? 0.9)}
          onChange={(event) => onUpdate({ markerOpacity: clamp(Number(event.target.value), 0.1, 1) })}
        />
      </label>
      <label className="v2-prop-group">
        <span>{t("waypoints.markerGlow")}</span>
        <input
          type="number"
          min={0}
          max={1}
          step={0.05}
          value={Number(navigation.markerGlowIntensity ?? 0.45)}
          onChange={(event) => onUpdate({ markerGlowIntensity: clamp(Number(event.target.value), 0, 1) })}
        />
      </label>
      <label className="v2-prop-group">
        <span>{t("waypoints.markerPulse")}</span>
        <input
          type="number"
          min={0}
          max={0.3}
          step={0.02}
          value={Number(navigation.markerPulseIntensity ?? 0.08)}
          onChange={(event) => onUpdate({ markerPulseIntensity: clamp(Number(event.target.value), 0, 0.3) })}
        />
      </label>
      <label className="v2-prop-group">
        <span>{t("waypoints.markerLight")}</span>
        <input
          type="number"
          min={0}
          max={3}
          step={0.1}
          value={Number(navigation.markerLightIntensity ?? 1)}
          onChange={(event) => onUpdate({ markerLightIntensity: clamp(Number(event.target.value), 0, 3) })}
        />
      </label>
      <p className="v2-ceiling-empty">{t("waypoints.markerLightHint")}</p>
    </div>
  );
}
