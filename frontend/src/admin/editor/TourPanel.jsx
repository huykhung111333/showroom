import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorSectionHeader } from "./EditorPanelPrimitives";

// Legacy Guided Tour is intentionally read-only during the migration window.
// Existing steps remain visible for audit/export, but all new authoring happens
// in Hotspots -> Annotation navigation.
export function TourPanel() {
  const { t } = useTranslation("editor");
  const steps = useProductEditorStore((state) => state.draftConfig.tour?.steps ?? []);

  return (
    <div className="pe-panel pe-tour-panel">
      <div className="pe-editor-section-header pe-tour-panel-header">
        <div className="pe-editor-section-title-wrap">
          <h3 className="pe-panel-title">{t("tourPanel.title")}</h3>
          <span className="pe-editor-section-meta">{t("tourPanel.stepsCount", { count: steps.length })}</span>
        </div>
      </div>

      <div className="pe-tour-deprecation" role="note">
        <AlertTriangle aria-hidden="true" size={16} />
        <div>
          <strong>{t("tourPanel.readOnlyTitle")}</strong>
          <p>{t("tourPanel.readOnlyDescription")}</p>
        </div>
      </div>

      <EditorSectionHeader meta={`${steps.length}/50`}>{t("tourPanel.steps")}</EditorSectionHeader>
      {steps.length === 0 ? (
        <p className="pe-muted">{t("tourPanel.noLegacySteps")}</p>
      ) : (
        <ol className="pe-tour-list">
          {steps.map((step, index) => (
            <li className="pe-tour-step pe-tour-step--readonly" key={step.localId ?? step.id ?? `step-${index}`}>
              <span className="pe-tour-step-num">{index + 1}</span>
              <span className="pe-tour-step-title">{step.title || t("tourPanel.untitledStep")}</span>
              <span className="pe-muted">{step.hotspotId ? t("tourPanel.linkedHotspot") : t("tourPanel.cameraOnly")}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
