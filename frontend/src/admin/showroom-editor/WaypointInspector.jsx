import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Lock, Trash2, Unlock } from "lucide-react";
import { ConfirmDialog, InfoHint } from "../AdminCommon";
import { formatVectorSummary } from "../showroomEditorHelpers";
import { Field, InspectorSection, NumberField, PanelNotice } from "./InspectorFields";

/**
 * X3 (MAINT-001): the right inspector's waypoint panel (identity, position/
 * facing, connections, actions), extracted verbatim out of
 * ShowroomEditorPage.jsx — no behavior change, just moved. See
 * tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export function WaypointInspector({
  allWaypoints,
  getReferences,
  onConnect,
  onDisconnect,
  onPreview,
  onRemove,
  onSelect,
  onSetEntry,
  onUpdate,
  waypoint,
}) {
  const { t } = useTranslation("showroomEditor");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [openSections, setOpenSections] = useState({
    "waypoint-identity": true,
    "waypoint-position": false,
    "waypoint-connections": true,
    "waypoint-actions": false,
  });
  const others = allWaypoints.filter((item) => item.id !== waypoint.id);
  const references = getReferences(waypoint.id);

  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }

  function toggleConnection(targetId, connected) {
    if (connected) onDisconnect(waypoint.id, targetId);
    else onConnect(waypoint.id, targetId);
  }

  function remove() {
    setConfirmDelete(false);
    onRemove(waypoint.id);
  }

  return (
    <>
      <InspectorSection id="waypoint-identity" title={t("waypointInspector.waypoint")} summary={waypoint.isEntry ? t("waypointInspector.entryPoint") : t("waypointInspector.navigationPoint")} summaryLabel={t("inspector.status")} open={openSections["waypoint-identity"]} onToggle={toggleSection}>
        <Field label={t("inspector.label")} value={waypoint.label ?? ""} onChange={(label) => onUpdate(waypoint.id, { label })} />
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={Boolean(waypoint.isEntry)}
            onChange={() => onSetEntry(waypoint.id)}
          />
          {t("waypointInspector.entryWaypoint")}
          <InfoHint text={t("waypointInspector.entryWaypointHint")} />
        </label>
      </InspectorSection>
      <InspectorSection id="waypoint-position" title={t("waypointInspector.positionAndFacing")} summary={formatVectorSummary(waypoint.position)} summaryLabel={t("inspector.position")} open={openSections["waypoint-position"]} onToggle={toggleSection}>
        <div className="v2-compact-field-grid">
          <NumberField label="X" value={waypoint.position[0]} onChange={(x) => onUpdate(waypoint.id, { position: [x, waypoint.position[1], waypoint.position[2]] })} />
          <NumberField label="Z" value={waypoint.position[2]} onChange={(z) => onUpdate(waypoint.id, { position: [waypoint.position[0], waypoint.position[1], z] })} />
          <NumberField
            label={t("waypointInspector.facingYaw")}
            value={waypoint.facingYaw ?? 0}
            step={1}
            onChange={(facingYaw) => onUpdate(waypoint.id, { facingYaw })}
            hint={t("waypointInspector.facingYawHint")}
          />
          <NumberField
            label={t("waypointInspector.facingPitch")}
            value={waypoint.facingPitch ?? 0}
            min={-85}
            max={85}
            step={1}
            onChange={(facingPitch) => onUpdate(waypoint.id, { facingPitch: Math.max(-85, Math.min(85, facingPitch)) })}
            hint={t("waypointInspector.facingPitchHint")}
          />
        </div>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" onClick={() => onPreview(waypoint.id)}>
          {t("waypointInspector.previewFromWaypoint")}
        </button>
      </InspectorSection>
      <InspectorSection id="waypoint-connections" title={t("waypointInspector.connections")} summary={t("waypointInspector.outgoingCount", { count: waypoint.connectsTo.length })} summaryLabel={t("inspector.connectionCount")} open={openSections["waypoint-connections"]} onToggle={toggleSection}>
        {others.length === 0 && <PanelNotice tone="info">{t("waypointInspector.addAnotherWaypointHint")}</PanelNotice>}
        {others.map((other) => {
          const connected = waypoint.connectsTo.includes(other.id);
          const twoWay = other.connectsTo.includes(waypoint.id);
          const otherLabel = other.label || t("waypoints.waypointLabel");
          return (
            <div key={other.id} className="v2-waypoint-connection-row">
              <input
                type="checkbox"
                checked={connected}
                aria-label={t("waypointInspector.connectionEnabled", { label: otherLabel })}
                onChange={() => toggleConnection(other.id, connected)}
              />
              <button type="button" className="v2-waypoint-link-button" onClick={() => onSelect(other.id)}>
                {otherLabel}
              </button>
              {connected && (
                <button
                  type="button"
                  className="v2-waypoint-connection-direction"
                  aria-label={t("waypointInspector.connectionDirection", {
                    direction: t(twoWay ? "waypointInspector.twoWay" : "waypointInspector.oneWay"),
                  })}
                  aria-pressed={twoWay}
                  title={twoWay ? t("waypointInspector.twoWayTitle") : t("waypointInspector.oneWayTitle")}
                  onClick={() => {
                    if (twoWay) onDisconnect(other.id, waypoint.id, { bothWays: false });
                    else onConnect(other.id, waypoint.id, { oneWay: true });
                  }}
                >
                  {twoWay ? <><Unlock size={12} /> {t("waypointInspector.twoWay")}</> : <><Lock size={12} /> {t("waypointInspector.oneWay")}</>}
                </button>
              )}
            </div>
          );
        })}
      </InspectorSection>
      <InspectorSection id="waypoint-actions" title={t("waypointInspector.actions")} summary={references.length > 0 ? t("waypointInspector.incomingConnectionsCount", { count: references.length }) : t("waypointInspector.noIncomingConnections")} summaryLabel={t("inspector.connectionCount")} open={openSections["waypoint-actions"]} onToggle={toggleSection}>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger v2-toolbar-btn--wide" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={13} /> {t("waypointInspector.deleteWaypoint")}
        </button>
      </InspectorSection>
      {confirmDelete && (
        <ConfirmDialog
          title={t("waypoints.removeWaypointTitle")}
          description={
            references.length > 0
              ? t("waypoints.removeWaypointDescriptionWithRefs", { count: references.length, names: references.map((item) => item.label || item.id).join(", ") })
              : t("waypointInspector.noIncomingConnectionsDescription")
          }
          confirmLabel={t("waypoints.remove")}
          confirmVariant="danger"
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}
