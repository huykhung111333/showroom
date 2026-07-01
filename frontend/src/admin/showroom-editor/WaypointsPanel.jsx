import { AlertTriangle, MapPin, Navigation, Plus, Star } from "lucide-react";

export function WaypointsPanel({
  analysis,
  navigation,
  onArmPlacement,
  onCancelPlacement,
  onHover,
  onRoom,
  onSelect,
  onSetMode,
  placing,
  selectedWaypointId,
}) {
  const waypoints = navigation?.waypoints ?? [];
  const active = navigation?.mode === "guided_waypoints";
  const unreachableIds = new Set(analysis?.unreachableIds ?? []);
  const invalidFromIds = new Set((analysis?.invalidEdges ?? []).map((edge) => edge.fromId));
  const issueCount = analysis?.issueCount ?? 0;

  return (
    <div className="v2-outliner">
      <div className="v2-navigation-panel-header">
        <div>
          <strong>Navigation</strong>
          <span>{active ? "Guided waypoints active" : "Free roam active"}</span>
        </div>
        <span className={`v2-navigation-mode-badge${active ? " is-active" : ""}`}>
          {active ? "Guided" : "Free roam"}
        </span>
      </div>

      <div className="v2-navigation-mode-card">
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
        {!active ? (
          <button type="button" className="v2-navigation-switch-cta" onClick={() => onSetMode("guided_waypoints")}>
            Switch to Guided waypoints
          </button>
        ) : (
          <div className="v2-navigation-settings-card">
            <header>
              <strong>Guided path</strong>
              <span>{analysis?.entryWaypoint ? `Entry: ${analysis.entryWaypoint.label || "Waypoint"}` : "Entry waypoint missing"}</span>
            </header>
            <p className={`v2-panel-msg${analysis?.entryWaypoint ? "" : " v2-panel-msg--error"}`}>
              {analysis?.entryWaypoint
                ? `${analysis.reachableCount ?? 0}/${waypoints.length} reachable. ${issueCount > 0 ? `${issueCount} issue${issueCount === 1 ? "" : "s"} need review.` : "No graph issues."}`
                : "Set one entry waypoint before publishing Guided mode."}
            </p>
            <MarkerDisplayControls navigation={navigation} onUpdate={(patch) => onRoom({ navigation: { ...navigation, ...patch } })} />
          </div>
        )}
      </div>

      <div className="v2-navigation-summary-grid">
        <SummaryPill label="Waypoints" value={waypoints.length} />
        <SummaryPill label="Entry" value={analysis?.entryWaypoint ? "Set" : "Missing"} tone={analysis?.entryWaypoint ? "ok" : "warn"} />
        <SummaryPill label="Reachable" value={`${analysis?.reachableCount ?? 0}/${waypoints.length}`} tone={analysis?.unreachableIds?.length ? "warn" : "ok"} />
        <SummaryPill label="Issues" value={issueCount} tone={issueCount > 0 ? "warn" : "ok"} />
      </div>

      <div className="v2-panel-search-row">
        {placing ? (
          <>
            <p className="v2-panel-msg" style={{ flex: 1, padding: 0 }}>Click the floor to place waypoint</p>
            <button type="button" className="v2-toolbar-btn" onClick={onCancelPlacement}>Cancel</button>
          </>
        ) : (
          <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onArmPlacement}>
            <Plus size={13} /> Add waypoint
          </button>
        )}
      </div>

      <div className="v2-tree-heading">
        <span>Waypoint graph</span>
      </div>
      {waypoints.map((waypoint) => {
        const hasWarning = unreachableIds.has(waypoint.id) || invalidFromIds.has(waypoint.id);
        return (
          <div
            key={waypoint.id}
            className={`v2-tree-row${selectedWaypointId === waypoint.id ? " selected" : ""}${hasWarning ? " has-warning" : ""}`}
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
                    <span className="v2-placement-badge v2-placement-badge--warning">
                      <AlertTriangle size={10} /> Check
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
          <strong>No waypoints yet</strong>
          <span>Add a waypoint to build a guided visitor path.</span>
        </div>
      )}
    </div>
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
  return (
    <div className="v2-navigation-display-settings">
      <label className="v2-toggle">
        <input
          type="checkbox"
          checked={navigation.showMarkerLabels !== false}
          onChange={(event) => onUpdate({ showMarkerLabels: event.target.checked })}
        />
        Marker labels
      </label>
      <label className="v2-prop-group">
        <span>Distance fade</span>
        <select value={navigation.markerDistanceFade ?? "none"} onChange={(event) => onUpdate({ markerDistanceFade: event.target.value })}>
          <option value="none">None</option>
          <option value="soft">Soft fade</option>
        </select>
      </label>
      <label className="v2-prop-group">
        <span>Occlusion</span>
        <select value={navigation.markerOcclusionBehavior ?? "always_visible"} onChange={(event) => onUpdate({ markerOcclusionBehavior: event.target.value })}>
          <option value="always_visible">Always visible</option>
          <option value="hide_when_blocked">Hide when blocked</option>
        </select>
      </label>
    </div>
  );
}
