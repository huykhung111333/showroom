import { useTranslation } from "react-i18next";
import { Camera, Trash2 } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorIconButton } from "./EditorIconButton";

const TRANSITION_PRESETS = [
  { value: "smooth_orbit", labelKey: "tourStepForm.transitions.smoothOrbit" },
  { value: "fly_in", labelKey: "tourStepForm.transitions.flyIn" },
  { value: "pan_across", labelKey: "tourStepForm.transitions.panAcross" },
  { value: "cut", labelKey: "tourStepForm.transitions.cut" },
];

export function TourStepForm({ localId }) {
  const { t } = useTranslation("editor");
  const step = useProductEditorStore((s) =>
    s.draftConfig.tour?.steps?.find((st) => st.localId === localId),
  );
  const updateTourStep = useProductEditorStore((s) => s.updateTourStep);
  const removeTourStep = useProductEditorStore((s) => s.removeTourStep);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const setCurrentCameraAsStep = useProductEditorStore((s) => s.setCurrentCameraAsStep);

  if (!step) return null;

  function field(key) {
    return (value) => updateTourStep(localId, { [key]: value });
  }

  return (
    <div className="pe-tour-step-form">
      <div className="pe-hotspot-form-header">
        <span className="pe-panel-title">{t("tourStepForm.editStep")}</span>
        <EditorIconButton aria-label={t("tourStepForm.removeStep")} tooltip={t("tourStepForm.removeStep")} tone="danger" onClick={() => removeTourStep(localId)}>
          <Trash2 size={14} strokeWidth={2} />
        </EditorIconButton>
      </div>

      <label className="pe-label">
        <span>{t("tourStepForm.stepTitle")}</span>
        <input
          value={step.title ?? ""}
          onChange={(e) => field("title")(e.target.value)}
          placeholder={t("tourStepForm.stepTitlePlaceholder")}
          maxLength={200}
        />
      </label>

      <label className="pe-label">
        <span>{t("tourStepForm.description")}</span>
        <textarea
          rows={1}
          value={step.description ?? ""}
          onChange={(e) => field("description")(e.target.value)}
          placeholder={t("tourStepForm.descriptionPlaceholder")}
          maxLength={2000}
        />
      </label>

      <div className="pe-dense-grid">
        <label className="pe-label">
          <span>{t("tourStepForm.transition")}</span>
          <select
            value={step.transitionPreset ?? "smooth_orbit"}
            onChange={(e) => field("transitionPreset")(e.target.value)}
          >
            {TRANSITION_PRESETS.map((preset) => (
              <option key={preset.value} value={preset.value}>{t(preset.labelKey)}</option>
            ))}
          </select>
        </label>
        <div className="pe-capture-row">
          <EditorIconButton
            disabled={!currentCameraState}
            aria-label={t("tourStepForm.captureCamera")}
            tooltip={currentCameraState ? t("tourStepForm.captureCamera") : t("tourStepForm.moveCameraFirst")}
            onClick={() => setCurrentCameraAsStep(localId, {
              cameraPosition: currentCameraState?.position,
              cameraTarget: currentCameraState?.target,
            })}
          >
            <Camera size={14} strokeWidth={2} />
          </EditorIconButton>
        </div>
      </div>

      <label className="pe-range-field">
        <span>{t("tourStepForm.transition")}<strong>{step.duration ?? 2000}ms</strong></span>
        <input
          type="range"
          min="0" max="5000" step="100"
          value={step.duration ?? 2000}
          onChange={(e) => field("duration")(parseInt(e.target.value, 10))}
        />
      </label>

      <label className="pe-range-field">
        <span>{t("tourStepForm.dwell")}<strong>{step.dwellDuration ?? 3000}ms</strong></span>
        <input
          type="range"
          min="0" max="15000" step="500"
          value={step.dwellDuration ?? 3000}
          onChange={(e) => field("dwellDuration")(parseInt(e.target.value, 10))}
        />
      </label>

      {step.cameraPosition && (
        <div className="pe-pos-display">
          <span className="pe-muted pe-pos-label">{t("tourStepForm.cameraPosition")}</span>
          <code className="pe-pos-code">[{step.cameraPosition.map((v) => v.toFixed(2)).join(", ")}]</code>
        </div>
      )}
    </div>
  );
}
