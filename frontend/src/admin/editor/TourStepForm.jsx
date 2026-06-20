import { useProductEditorStore } from "../../stores/useProductEditorStore";

const TRANSITION_PRESETS = [
  { value: "smooth_orbit", label: "Smooth orbit" },
  { value: "fly_in", label: "Fly in" },
  { value: "pan_across", label: "Pan across" },
  { value: "cut", label: "Cut (instant)" },
];

export function TourStepForm({ localId }) {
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
        <span className="pe-panel-title">Edit Step</span>
        <button type="button" className="pe-danger-btn" onClick={() => removeTourStep(localId)}>
          Remove
        </button>
      </div>

      <label className="pe-label">
        <span>Step title</span>
        <input
          value={step.title ?? ""}
          onChange={(e) => field("title")(e.target.value)}
          placeholder="What to show at this step"
          maxLength={200}
        />
      </label>

      <label className="pe-label">
        <span>Description</span>
        <textarea
          rows={2}
          value={step.description ?? ""}
          onChange={(e) => field("description")(e.target.value)}
          placeholder="Narration or caption"
          maxLength={2000}
        />
      </label>

      <label className="pe-label">
        <span>Transition</span>
        <select
          value={step.transitionPreset ?? "smooth_orbit"}
          onChange={(e) => field("transitionPreset")(e.target.value)}
        >
          {TRANSITION_PRESETS.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </label>

      <label className="pe-label">
        <span>Transition duration ({step.duration ?? 2000}ms)</span>
        <input
          type="range"
          min="0" max="5000" step="100"
          value={step.duration ?? 2000}
          onChange={(e) => field("duration")(parseInt(e.target.value, 10))}
        />
      </label>

      <label className="pe-label">
        <span>Dwell duration ({step.dwellDuration ?? 3000}ms)</span>
        <input
          type="range"
          min="0" max="15000" step="500"
          value={step.dwellDuration ?? 3000}
          onChange={(e) => field("dwellDuration")(parseInt(e.target.value, 10))}
        />
      </label>

      <div className="pe-capture-row">
        <button
          type="button"
          disabled={!currentCameraState}
          title={currentCameraState ? "Set this step's camera to the current canvas view" : "Move the camera in the canvas first"}
          onClick={() => setCurrentCameraAsStep(localId, {
            cameraPosition: currentCameraState?.position,
            cameraTarget: currentCameraState?.target,
          })}
        >
          ↺ Capture current view
        </button>
      </div>

      {step.cameraPosition && (
        <div className="pe-pos-display">
          <span className="pe-muted pe-pos-label">Camera position</span>
          <code className="pe-pos-code">[{step.cameraPosition.map((v) => v.toFixed(2)).join(", ")}]</code>
        </div>
      )}
    </div>
  );
}
