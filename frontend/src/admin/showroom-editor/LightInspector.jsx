import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Crosshair, Trash2 } from "lucide-react";
import { ConfirmDialog } from "../AdminCommon";
import { CEILING_LIGHT_TYPES } from "../../showroom-v2/ceilingLights";
import { LOCAL_LIGHT_TYPES } from "../../showroom-v2/localLights";
import { KelvinPicker } from "./LightingPanel";
import { formatVectorSummary } from "../showroomEditorHelpers";
import { Field, InspectorSection, NumberField, PanelNotice } from "./InspectorFields";

/**
 * X3 (MAINT-001): the right inspector's ceiling-light panel, extracted
 * verbatim out of ShowroomEditorPage.jsx — no behavior change, just moved.
 * See tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export function LightInspector({
  canAimAtSelectedProduct,
  light,
  shadowBudgetUsed,
  onAimAtSelectedProduct,
  onAttachToCeiling,
  onCenterInView,
  onRemove,
  onUpdate,
  outsideRoomBounds,
}) {
  const { t } = useTranslation("showroomEditor");
  const isPointLight = light.type === LOCAL_LIGHT_TYPES.POINT;
  const [openSections, setOpenSections] = useState({
    "light-identity": true,
    "light-position": false,
    "light-quality": true,
    "light-actions": false,
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }
  const updateVector = (key, index, value) => {
    const vector = Array.isArray(light[key]) ? [...light[key]] : [0, 0, 0];
    vector[index] = Number(value);
    onUpdate({ [key]: vector });
  };
  return (
    <div className="v2-light-inspector">
      <InspectorSection id="light-identity" title={t("lightInspector.identity")} summary={light.enabled ? t("lightInspector.enabled") : t("lightInspector.disabled")} summaryLabel={t("inspector.status")} open={openSections["light-identity"]} onToggle={toggleSection}>
        <Field label={t("inspector.label")} value={light.label} onChange={(label) => onUpdate({ label })} />
        <label className="v2-prop-group">
          <span>{t("lightInspector.type")}</span>
          <select value={light.type} disabled={isPointLight} onChange={(event) => onUpdate({ type: event.target.value })}>
            {isPointLight ? (
              <option value={LOCAL_LIGHT_TYPES.POINT}>{t("lightInspector.pointLight")}</option>
            ) : (
              <>
                <option value={CEILING_LIGHT_TYPES.PANEL}>{t("lightInspector.panelLight")}</option>
                <option value={CEILING_LIGHT_TYPES.SPOT}>{t("lightInspector.spotlight")}</option>
              </>
            )}
          </select>
        </label>
        <label className="v2-toggle">
          <input type="checkbox" checked={light.enabled} onChange={(event) => onUpdate({ enabled: event.target.checked })} />
          {t("lightInspector.enabled")}
        </label>
      </InspectorSection>

      <InspectorSection id="light-position" title={t("lightInspector.position")} summary={formatVectorSummary(light.position)} summaryLabel={t("inspector.position")} open={openSections["light-position"]} onToggle={toggleSection}>
        {outsideRoomBounds && <PanelNotice tone="warning">{t("lightInspector.outsideRoomBounds")}</PanelNotice>}
        <div className="v2-compact-field-grid">
          <NumberField label="X" value={light.position[0]} step={0.1} onChange={(value) => updateVector("position", 0, value)} />
          <NumberField label="Y" value={light.position[1]} step={0.1} onChange={(value) => updateVector("position", 1, value)} />
          <NumberField label="Z" value={light.position[2]} step={0.1} onChange={(value) => updateVector("position", 2, value)} />
        </div>
        <div className="v2-compact-field-grid">
          <button type="button" className="v2-toolbar-btn" onClick={onCenterInView} title={t("lightInspector.centerInViewTitle")}>
            <Crosshair size={13} /> {t("lightInspector.centerInView")}
          </button>
          {!isPointLight && (
            <button type="button" className="v2-toolbar-btn" onClick={onAttachToCeiling} title={t("lightInspector.attachToCeilingTitle")}>
              {t("lightInspector.attachToCeiling")}
            </button>
          )}
        </div>
      </InspectorSection>

      <InspectorSection id="light-quality" title={t("lightInspector.light")} summary={light.intensity} summaryLabel={t("lightInspector.intensity")} open={openSections["light-quality"]} onToggle={toggleSection}>
        <div className="v2-light-color-control">
          <span className="v2-light-color-label">{t("lightInspector.color")}</span>
          <label className="v2-light-color-picker">
            <input
              type="color"
              value={light.color}
              aria-label={t("lightInspector.colorValue", { value: light.color.toUpperCase() })}
              onChange={(event) => onUpdate({ color: event.target.value })}
            />
            <span className="v2-light-color-value">{light.color.toUpperCase()}</span>
          </label>
          <KelvinPicker color={light.color} onUpdate={onUpdate} />
        </div>
        <NumberField label={t("lightInspector.intensity")} value={light.intensity} min={0} max={isPointLight ? 50 : 20} step={0.1} onChange={(intensity) => onUpdate({ intensity })} />
        {isPointLight ? (
          <>
            <NumberField
              label={t("lightInspector.distance")}
              value={light.distance}
              min={0}
              max={50}
              step={0.5}
              onChange={(distance) => onUpdate({ distance })}
              hint={t("lightInspector.pointDistanceHint")}
            />
            <PanelNotice tone="info">{t("lightInspector.pointLightNoShadows")}</PanelNotice>
          </>
        ) : light.type === CEILING_LIGHT_TYPES.PANEL ? (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label={t("lightInspector.width")} value={light.width} min={0.1} max={8} step={0.1} onChange={(width) => onUpdate({ width })} />
              <NumberField label={t("lightInspector.height")} value={light.height} min={0.1} max={8} step={0.1} onChange={(height) => onUpdate({ height })} />
            </div>
            <NumberField
              label={t("lightInspector.yaw")}
              value={light.rotation?.[1] ?? 0}
              step={0.05}
              onChange={(yaw) => onUpdate({ rotation: [light.rotation?.[0] ?? Math.PI / 2, yaw, light.rotation?.[2] ?? 0] })}
              hint={t("lightInspector.yawHint")}
            />
          </>
        ) : (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label={t("lightInspector.targetX")} value={light.target[0]} step={0.1} onChange={(value) => updateVector("target", 0, value)} />
              <NumberField label={t("lightInspector.targetY")} value={light.target[1]} step={0.1} onChange={(value) => updateVector("target", 1, value)} />
              <NumberField label={t("lightInspector.targetZ")} value={light.target[2]} step={0.1} onChange={(value) => updateVector("target", 2, value)} />
            </div>
            <div className="v2-compact-field-grid">
              <NumberField
                label={t("lightInspector.angle")}
                value={light.angle}
                min={0.1}
                max={1.2}
                step={0.05}
                onChange={(angle) => onUpdate({ angle })}
                hint={t("lightInspector.angleHint")}
              />
              <NumberField
                label={t("lightInspector.penumbra")}
                value={light.penumbra}
                min={0}
                max={1}
                step={0.05}
                onChange={(penumbra) => onUpdate({ penumbra })}
                hint={t("lightInspector.penumbraHint")}
              />
              <NumberField
                label={t("lightInspector.distance")}
                value={light.distance}
                min={0}
                max={50}
                step={0.5}
                onChange={(distance) => onUpdate({ distance })}
                hint={t("lightInspector.distanceHint")}
              />
            </div>
            <label className="v2-toggle">
              <input type="checkbox" checked={light.castShadow === true} onChange={(event) => onUpdate({ castShadow: event.target.checked })} />
              {t("lightInspector.castShadow")}
            </label>
            <PanelNotice tone="info">{t("lightInspector.shadowBudget", { count: shadowBudgetUsed, max: 2 })}</PanelNotice>
            <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canAimAtSelectedProduct} onClick={onAimAtSelectedProduct}>
              {t("lightInspector.aimAtSelectedProduct")}
            </button>
          </>
        )}
      </InspectorSection>

      <InspectorSection id="light-actions" title={t("lightInspector.actions")} summary={t("lightInspector.editorHelperOnly")} summaryLabel={t("inspector.status")} open={openSections["light-actions"]} onToggle={toggleSection}>
        <PanelNotice tone="info">{t("lightInspector.markerVisibleOnlyInEditor")}</PanelNotice>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide v2-toolbar-btn--danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={13} /> {t("lightInspector.deleteLight")}
        </button>
      </InspectorSection>
      {confirmDelete && (
        <ConfirmDialog
          title={t("lightInspector.deleteLightTitle")}
          description={t("lightInspector.deleteLightDescription", { label: light.label })}
          confirmLabel={t("lightInspector.delete")}
          confirmVariant="danger"
          onConfirm={() => { setConfirmDelete(false); onRemove(); }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}
