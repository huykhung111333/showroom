import { useState } from "react";
import { Lock, MapPin, Plus, Star, Trash2, Unlock } from "lucide-react";
import { ConfirmDialog } from "../AdminCommon";

export function WaypointsPanel({
  getReferences,
  navigation,
  onArmPlacement,
  onCancelPlacement,
  onConnect,
  onDisconnect,
  onPreview,
  onRemove,
  onSelect,
  onSetEntry,
  onUpdate,
  onUpdateSettings,
  placing,
  selectedWaypointId,
}) {
  const [pendingDeleteId, setPendingDeleteId] = useState(null);
  const waypoints = navigation?.waypoints ?? [];
  const active = navigation?.mode === "guided_waypoints";
  const selected = waypoints.find((w) => w.id === selectedWaypointId) ?? null;
  const referencingSelected = pendingDeleteId ? getReferences(pendingDeleteId) : [];

  function connectionCount(waypoint) {
    return waypoint.connectsTo.length;
  }

  function confirmDelete() {
    const id = pendingDeleteId;
    setPendingDeleteId(null);
    if (selectedWaypointId === id) onSelect(null);
    onRemove(id);
  }

  return (
    <div className="v2-outliner">
      {!active && (
        <p className="v2-panel-msg">
          Switch the showroom to "Guided waypoints" mode in the Inspector (Visitor start
          section) to make these waypoints active for visitors. You can still author them now.
        </p>
      )}
      <div className="v2-tree-heading">
        <span>Waypoints ({waypoints.length})</span>
      </div>
      <div className="v2-panel-search-row">
        {placing ? (
          <>
            <p className="v2-panel-msg" style={{ flex: 1, padding: 0 }}>Click the floor to place the waypoint…</p>
            <button type="button" className="v2-toolbar-btn" onClick={onCancelPlacement}>Cancel</button>
          </>
        ) : (
          <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onArmPlacement}>
            <Plus size={13} /> Add waypoint
          </button>
        )}
      </div>
      {waypoints.map((waypoint) => (
        <div
          key={waypoint.id}
          className={`v2-tree-row${selectedWaypointId === waypoint.id ? " selected" : ""}`}
        >
          <button type="button" className="v2-tree-select" onClick={() => onSelect(waypoint.id)}>
            <span className="v2-tree-thumb v2-tree-thumb--empty" aria-hidden="true">
              <MapPin size={14} />
            </span>
            <span className="v2-tree-select-info">
              <span className="v2-tree-label">{waypoint.label || "Waypoint"}</span>
              <span className="v2-tree-meta">
                <span className="v2-placement-badge v2-placement-badge--background">
                  {connectionCount(waypoint)} connection{connectionCount(waypoint) === 1 ? "" : "s"}
                </span>
                {waypoint.isEntry && <span className="v2-placement-badge v2-placement-badge--interactive">Entry</span>}
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-label={waypoint.isEntry ? "Entry point" : "Set as entry point"}
            title={waypoint.isEntry ? "Entry point" : "Set as entry point"}
            onClick={() => onSetEntry(waypoint.id)}
          >
            <Star size={13} fill={waypoint.isEntry ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            aria-label={`Remove ${waypoint.label || "waypoint"}`}
            title="Remove waypoint"
            onClick={() => setPendingDeleteId(waypoint.id)}
          >
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      {waypoints.length === 0 && !placing && (
        <div className="v2-panel-empty">
          <MapPin size={20} />
          <strong>No waypoints yet</strong>
          <span>Add a waypoint to start building a guided path.</span>
        </div>
      )}
      {selected && (
        <WaypointEditor
          allWaypoints={waypoints}
          onConnect={onConnect}
          onDisconnect={onDisconnect}
          onPreview={onPreview}
          onUpdate={onUpdate}
          waypoint={selected}
        />
      )}
      {pendingDeleteId && (
        <ConfirmDialog
          title="Remove this waypoint?"
          description={
            referencingSelected.length > 0
              ? `${referencingSelected.length} other waypoint(s) connect to this one (${referencingSelected.map((w) => w.label || w.id).join(", ")}). Removing it will also remove those connections.`
              : "This waypoint has no incoming connections from other waypoints."
          }
          confirmLabel="Remove"
          confirmVariant="danger"
          onConfirm={confirmDelete}
          onCancel={() => setPendingDeleteId(null)}
        />
      )}
      <DisplaySettings navigation={navigation} onUpdateSettings={onUpdateSettings} />
    </div>
  );
}

function DisplaySettings({ navigation, onUpdateSettings }) {
  const fadeEnabled = Boolean(navigation?.markerDistanceFadeEnabled);
  return (
    <>
      <div className="v2-tree-heading"><span>Display</span></div>
      <div className="v2-inspector-group-body">
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={navigation?.markerLabelsEnabled !== false}
            onChange={(event) => onUpdateSettings({ markerLabelsEnabled: event.target.checked })}
          />
          Show labels
        </label>
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={fadeEnabled}
            onChange={(event) => onUpdateSettings({ markerDistanceFadeEnabled: event.target.checked })}
          />
          Fade out at distance
        </label>
        {fadeEnabled && (
          <NumberInput
            label="Fade radius (m)"
            value={navigation?.markerDistanceFadeRadius ?? 15}
            step={1}
            onChange={(value) => onUpdateSettings({ markerDistanceFadeRadius: value })}
          />
        )}
        <label className="v2-prop-group">
          <span>When blocked by an object</span>
          <select
            value={navigation?.markerOcclusionBehavior ?? "always_visible"}
            onChange={(event) => onUpdateSettings({ markerOcclusionBehavior: event.target.value })}
          >
            <option value="always_visible">Always visible</option>
            <option value="hide_when_occluded">Hide when occluded</option>
          </select>
        </label>
      </div>
    </>
  );
}

function WaypointEditor({ allWaypoints, onConnect, onDisconnect, onPreview, onUpdate, waypoint }) {
  const others = allWaypoints.filter((w) => w.id !== waypoint.id);

  function toggleConnection(targetId, connected) {
    if (connected) onDisconnect(waypoint.id, targetId);
    else onConnect(waypoint.id, targetId);
  }

  return (
    <div className="v2-inspector-group-body">
      <label className="v2-prop-group">
        <span>Label</span>
        <input
          type="text"
          value={waypoint.label}
          onChange={(event) => onUpdate(waypoint.id, { label: event.target.value })}
        />
      </label>
      <div className="v2-compact-field-grid">
        <NumberInput label="X" value={waypoint.position[0]} onChange={(x) => onUpdate(waypoint.id, { position: [x, waypoint.position[1], waypoint.position[2]] })} />
        <NumberInput label="Z" value={waypoint.position[2]} onChange={(z) => onUpdate(waypoint.id, { position: [waypoint.position[0], waypoint.position[1], z] })} />
        <NumberInput label="Facing yaw" value={waypoint.facingYaw} step={1} onChange={(facingYaw) => onUpdate(waypoint.id, { facingYaw })} />
      </div>
      <div className="v2-inline-upload-actions">
        <button type="button" className="v2-toolbar-btn" onClick={() => onPreview(waypoint.id)}>Preview from waypoint</button>
      </div>
      <div className="v2-tree-heading"><span>Connects to</span></div>
      {others.length === 0 && <p className="v2-panel-msg">Add another waypoint to connect this one to it.</p>}
      {others.map((other) => {
        const connected = waypoint.connectsTo.includes(other.id);
        return (
          <label key={other.id} className="v2-toggle">
            <input type="checkbox" checked={connected} onChange={() => toggleConnection(other.id, connected)} />
            {other.label || "Waypoint"}
            {connected && (
              <button
                type="button"
                aria-label="Toggle one-way"
                title={other.connectsTo.includes(waypoint.id) ? "Two-way — click to make one-way" : "One-way — click to make two-way"}
                onClick={(event) => {
                  event.preventDefault();
                  if (other.connectsTo.includes(waypoint.id)) onDisconnect(other.id, waypoint.id);
                  else onConnect(other.id, waypoint.id);
                }}
              >
                {other.connectsTo.includes(waypoint.id) ? <Unlock size={12} /> : <Lock size={12} />}
              </button>
            )}
          </label>
        );
      })}
    </div>
  );
}

function NumberInput({ label, onChange, step = 0.1, value }) {
  return (
    <label className="v2-prop-group">
      <span>{label}</span>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
