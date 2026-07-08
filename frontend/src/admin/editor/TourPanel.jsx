import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Video } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { TourStepForm } from "./TourStepForm";
import { EditorIconButton } from "./EditorIconButton";
import { EditorActionRow, EditorSection, EditorSectionHeader } from "./EditorPanelPrimitives";

export function TourPanel() {
  const { t } = useTranslation("editor");
  const tour = useProductEditorStore((s) => s.draftConfig.tour ?? { enabled: false, autoPlay: false, loopMode: "none", steps: [] });
  const selectedId = useProductEditorStore((s) => s.selectedTourStepLocalId);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const addTourStep = useProductEditorStore((s) => s.addTourStep);
  const reorderTourSteps = useProductEditorStore((s) => s.reorderTourSteps);
  const selectTourStep = useProductEditorStore((s) => s.selectTourStep);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);

  const steps = tour.steps ?? [];
  const dragIndexRef = useRef(null);

  function updateTour(patch) {
    updateConfig({ tour: { ...tour, ...patch } });
  }

  function handleCaptureCurrent() {
    addTourStep(currentCameraState);
  }

  function handleDragStart(index) {
    dragIndexRef.current = index;
  }

  function handleDrop(index) {
    const from = dragIndexRef.current;
    if (from !== null && from !== index) {
      reorderTourSteps(from, index);
    }
    dragIndexRef.current = null;
  }

  return (
    <div className="pe-panel pe-tour-panel">
      <div className="pe-editor-section-header pe-tour-panel-header">
        <div className="pe-editor-section-title-wrap">
          <h3 className="pe-panel-title">{t("tourPanel.title")}</h3>
          <span className="pe-editor-section-meta">{tour.enabled ? t("introPanel.enabled") : t("introPanel.disabled")} - {t("tourPanel.stepsCount", { count: steps.length })}</span>
        </div>
        <EditorActionRow>
          <EditorIconButton
            aria-label={t("tourPanel.captureCurrentView")}
            className="pe-tour-add-step"
            tooltip={t("tourPanel.captureCurrentView")}
            onClick={handleCaptureCurrent}
            disabled={steps.length >= 50}
          >
            <Video size={14} strokeWidth={2} />
            <Plus size={10} strokeWidth={2.4} />
          </EditorIconButton>
        </EditorActionRow>
      </div>

      <EditorSection className="pe-editor-section--flush">
        <label className="pe-label pe-label--inline">
          <input
            type="checkbox"
            checked={tour.enabled === true}
            onChange={(e) => updateTour({ enabled: e.target.checked })}
          />
          <span>{t("tourPanel.enableTour")}</span>
        </label>

      {tour.enabled && (
        <div className="pe-tour-settings-grid">
          <label className="pe-label pe-label--inline">
            <input
              type="checkbox"
              checked={tour.autoPlay === true}
              onChange={(e) => updateTour({ autoPlay: e.target.checked })}
            />
            <span>{t("tourPanel.autoPlayOnLoad")}</span>
          </label>

          <label className="pe-label">
            <span>{t("tourPanel.loopMode")}</span>
            <select value={tour.loopMode ?? "none"} onChange={(e) => updateTour({ loopMode: e.target.value })}>
              <option value="none">{t("tourPanel.noLoop")}</option>
              <option value="loop">{t("tourPanel.loop")}</option>
              <option value="ping_pong">{t("tourPanel.pingPong")}</option>
            </select>
          </label>
        </div>
      )}
      </EditorSection>

      <EditorSectionHeader meta={`${steps.length}/50`}>{t("tourPanel.steps")}</EditorSectionHeader>

      {steps.length === 0 && (
        <p className="pe-muted" style={{ fontSize: "12px", marginTop: "0.5rem" }}>
          {t("tourPanel.captureHint")}
        </p>
      )}

      <ul className="pe-tour-list">
        {steps.map((step, i) => {
          const stepId = step.localId ?? step.id ?? `step-${i}`;

          return (
            <li
              key={stepId}
              className={`pe-tour-step${selectedId === stepId ? " pe-tour-step--active" : ""}`}
              role="button"
              tabIndex={0}
              draggable
              onDragStart={() => handleDragStart(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(i)}
              onClick={() => selectTourStep(selectedId === stepId ? null : stepId)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  selectTourStep(selectedId === stepId ? null : stepId);
                }
              }}
            >
              <span className="pe-tour-step-num">{i + 1}</span>
              <span className="pe-tour-step-title">{step.title || t("tourPanel.untitledStep")}</span>
              <span className="pe-muted" style={{ fontSize: "10px", flexShrink: 0 }}>
                {step.duration}ms
              </span>
            </li>
          );
        })}
      </ul>

      {selectedId && <TourStepForm localId={selectedId} />}
    </div>
  );
}
