import { AlertTriangle, Camera, ChevronDown, Eye, MapPin, Navigation, Plus, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, InfoHint } from "../AdminCommon";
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
import { WAYPOINT_MARKER_SHAPES } from "../../showroom-v2/waypointNavigation";

export function WaypointsPanel({
  analysis,
  getReferences,
  navigation,
  onArmPlacement,
  onCancelPlacement,
  onEyeHeight,
  onHover,
  onPreviewFromSpawn,
  onRemove,
  onRoom,
  onSelect,
  onSetMode,
  onSetSpawnFromCamera,
  onSpawn,
  placing,
  roomConfig,
  selectedWaypointId,
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const waypoints = navigation?.waypoints ?? [];
  const active = navigation?.mode === "guided_waypoints";
  const unreachableIds = new Set(analysis?.unreachableIds ?? []);
  const invalidFromIds = new Set((analysis?.invalidEdges ?? []).map((edge) => edge.fromId));
  const outOfBoundsIds = new Set(analysis?.outOfBoundsIds ?? []);
  const issueCount = analysis?.issueCount ?? 0;

  function warningReasons(waypointId) {
    const reasons = [];
    if (unreachableIds.has(waypointId)) reasons.push("Not reachable from entry");
    if (invalidFromIds.has(waypointId)) reasons.push("Connects to a missing waypoint");
    if (outOfBoundsIds.has(waypointId)) reasons.push("Outside the walkable area");
    return reasons;
  }

  return (
    <div className="v2-outliner">
      <div className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>
            Navigation mode
            <InfoHint text="Free roam: visitors walk anywhere using WASD/mouse-look, using the Spawn point and Movement settings below. Guided waypoints: visitors are moved along a fixed path you build below and free movement is disabled. Switching modes doesn't delete either configuration — you can switch back and forth." />
          </span>
        </div>
        <div className="v2-navigation-mode-switch" role="group" aria-label="Visitor navigation mode">
          <button
            type="button"
            className={!active ? "is-active" : ""}
            onClick={() => onSetMode("free_roam")}
          >
            Free roam
          </button>
          <button
            type="button"
            className={active ? "is-active" : ""}
            onClick={() => onSetMode("guided_waypoints")}
          >
            Guided waypoints
          </button>
        </div>
      </div>

      {active ? (
        <>
          {!analysis?.entryWaypoint && (
            <p className="v2-panel-msg v2-panel-msg--error">
              Set one entry waypoint before publishing Guided mode.
            </p>
          )}

          <div className="v2-navigation-summary-grid">
            <SummaryPill label="Waypoints" value={waypoints.length} />
            <SummaryPill label="Entry" value={analysis?.entryWaypoint ? "Set" : "Missing"} tone={analysis?.entryWaypoint ? "ok" : "warn"} />
            <SummaryPill label="Reachable" value={`${analysis?.reachableCount ?? 0}/${waypoints.length}`} tone={analysis?.unreachableIds?.length ? "warn" : "ok"} />
            <SummaryPill label="Issues" value={issueCount} tone={issueCount > 0 ? "warn" : "ok"} />
          </div>

          {placing && (
            <div className="v2-panel-search-row">
              <p className="v2-panel-msg" style={{ flex: 1, padding: 0 }}>Click the floor to place waypoint</p>
              <button type="button" className="v2-toolbar-btn" onClick={onCancelPlacement}>Cancel</button>
            </div>
          )}

          <div className="v2-tree-heading v2-tree-heading--with-action">
            <span>Waypoint graph</span>
            {!placing && (
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onArmPlacement}>
                <Plus size={13} /> Add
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
                      <span className="v2-tree-label">{waypoint.label || "Waypoint"}</span>
                      <span className="v2-tree-meta">
                        <span className="v2-placement-badge v2-placement-badge--background">
                          {waypoint.connectsTo.length} connection{waypoint.connectsTo.length === 1 ? "" : "s"}
                        </span>
                        {waypoint.isEntry && <span className="v2-placement-badge v2-placement-badge--interactive">Entry</span>}
                        {hasWarning && (
                          <span className="v2-placement-badge v2-placement-badge--warning" title={reasons.join("; ")}>
                            <AlertTriangle size={10} /> Check
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="v2-tree-delete"
                    aria-label="Delete waypoint"
                    title="Delete waypoint"
                    onClick={() => setConfirmDeleteId(waypoint.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}

            {waypoints.length === 0 && !placing && (
              <div className="v2-panel-empty">
                <Navigation size={20} />
                <strong>No waypoints yet</strong>
                <span>Add a waypoint to build a guided visitor path.</span>
              </div>
            )}
          </div>
          {confirmDeleteId && (() => {
            const target = waypoints.find((item) => item.id === confirmDeleteId);
            const references = getReferences?.(confirmDeleteId) ?? [];
            return (
              <ConfirmDialog
                title="Remove this waypoint?"
                description={
                  references.length > 0
                    ? `${references.length} other waypoint(s) connect to this one (${references.map((item) => item.label || item.id).join(", ")}). Removing it will also remove those connections.`
                    : `Remove "${target?.label || "this waypoint"}"? This waypoint has no incoming connections from other waypoints.`
                }
                confirmLabel="Remove"
                confirmVariant="danger"
                onConfirm={() => { onRemove?.(confirmDeleteId); setConfirmDeleteId(null); }}
                onCancel={() => setConfirmDeleteId(null)}
              />
            );
          })()}

          <CollapsibleGroup title="Marker display" summary="Labels, fade, shape, color">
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
          <span>Spawn point</span>
        </div>
        <p className="v2-ceiling-empty">Where visitors start and which way they face.</p>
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
            label="Facing"
            value={facingYaw}
            step={1}
            onChange={(yaw) => onSpawn({ direction: yawDegreesToDirection(yaw) })}
          />
        </div>
        <div className="v2-navigation-action-row">
          <button type="button" className="v2-toolbar-btn" onClick={onSetSpawnFromCamera}>
            <Camera size={13} /> Set from camera
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={onPreviewFromSpawn}>
            <Eye size={13} /> Preview
          </button>
        </div>
      </div>

      <div className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>Movement</span>
        </div>
        <p className="v2-ceiling-empty">How visitors walk and look around.</p>
        <div className="v2-navigation-field-grid">
          <NavNumberField
            label="Walk speed"
            value={walkSpeed}
            step={0.1}
            min={MIN_WALK_SPEED}
            max={MAX_WALK_SPEED}
            onChange={(value) => onRoom({ walkSpeed: clamp(value, MIN_WALK_SPEED, MAX_WALK_SPEED) })}
            hint="How fast the visitor moves in meters per second while holding a WASD/arrow key. Higher feels rushed for a small room; lower feels sluggish in a large one."
          />
          <NavNumberField
            label="Eye height"
            value={eyeHeight}
            step={0.05}
            min={MIN_EYE_HEIGHT}
            max={MAX_EYE_HEIGHT}
            onChange={onEyeHeight}
            hint="How tall the visitor's viewpoint is, in meters from the floor — like their eye level. Lower feels like a child or crouching; higher feels like an unusually tall adult."
          />
          <NavNumberField
            label="Look speed"
            value={lookSensitivity}
            step={0.1}
            min={MIN_LOOK_SENSITIVITY}
            max={MAX_LOOK_SENSITIVITY}
            onChange={(value) => onRoom({ lookSensitivity: clamp(value, MIN_LOOK_SENSITIVITY, MAX_LOOK_SENSITIVITY) })}
            hint="How far the camera turns per unit of mouse/touch movement — mouse-look sensitivity. 1.0 is a moderate default; higher makes small mouse moves spin the view further."
          />
        </div>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={collisionEnabled}
            onChange={(event) => onRoom({ collisionDefault: event.target.checked })}
          />
          Collision by default
          <InfoHint text="When on, Free roam movement is clamped to inside the room walls (Bounded room) or the visitor radius (Infinite studio) — visitors can't walk past that boundary. When off, visitors can walk freely with no boundary. This does not add collision against individual placed products." />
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
  const fadeEnabled = navigation.markerDistanceFadeEnabled === true;
  return (
    <div className="v2-navigation-display-settings">
      <div className="v2-toggle-row">
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={navigation.markerLabelsEnabled !== false}
            onChange={(event) => onUpdate({ markerLabelsEnabled: event.target.checked })}
          />
          Marker labels
        </label>
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={fadeEnabled}
            onChange={(event) => onUpdate({ markerDistanceFadeEnabled: event.target.checked })}
          />
          Distance fade
          <InfoHint text="When on, waypoint markers fade out and disappear as the visitor moves farther away from them, instead of staying fully visible at any distance. Fade radius below sets how far away (in meters) a marker becomes fully invisible." />
        </label>
      </div>
      {fadeEnabled && (
        <label className="v2-prop-group v2-toggle-subfield">
          <span>Fade radius (m)</span>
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
          Occlusion
          <InfoHint text="Always visible: waypoint markers show through walls and products, like an X-ray. Hide when blocked: markers fade out when a wall or product is physically between the visitor and the marker — more realistic, but markers behind objects become invisible." />
        </span>
        <select value={navigation.markerOcclusionBehavior ?? "always_visible"} onChange={(event) => onUpdate({ markerOcclusionBehavior: event.target.value })}>
          <option value="always_visible">Always visible</option>
          <option value="hide_when_occluded">Hide when blocked</option>
        </select>
      </label>
      <label className="v2-prop-group">
        <span>Marker shape</span>
        <select value={navigation.markerShape ?? WAYPOINT_MARKER_SHAPES.ORB} onChange={(event) => onUpdate({ markerShape: event.target.value })}>
          <option value={WAYPOINT_MARKER_SHAPES.ORB}>Orb</option>
          <option value={WAYPOINT_MARKER_SHAPES.RING}>Ring</option>
          <option value={WAYPOINT_MARKER_SHAPES.DIAMOND}>Diamond</option>
        </select>
      </label>
      <label className="v2-prop-group">
        <span>Marker color</span>
        <input
          type="color"
          value={navigation.markerColor ?? "#facc15"}
          onChange={(event) => onUpdate({ markerColor: event.target.value })}
        />
      </label>
      <label className="v2-prop-group">
        <span>Marker light</span>
        <input
          type="number"
          min={0}
          max={3}
          step={0.1}
          value={Number(navigation.markerLightIntensity ?? 1)}
          onChange={(event) => onUpdate({ markerLightIntensity: clamp(Number(event.target.value), 0, 3) })}
        />
      </label>
      <p className="v2-ceiling-empty">0 = glow only, no light cast onto the room. The entry waypoint always keeps its own accent ring regardless of these settings.</p>
    </div>
  );
}
