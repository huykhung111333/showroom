import { useRef } from "react";
import { Plus, Video } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { TourStepForm } from "./TourStepForm";
import { EditorIconButton } from "./EditorIconButton";
import { EditorActionRow, EditorSection, EditorSectionHeader } from "./EditorPanelPrimitives";

export function TourPanel() {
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
          <h3 className="pe-panel-title">Tour Guide</h3>
          <span className="pe-editor-section-meta">{tour.enabled ? "Enabled" : "Disabled"} - {steps.length}/50 steps</span>
        </div>
        <EditorActionRow>
          <EditorIconButton
            aria-label="Capture current view as tour step"
            className="pe-tour-add-step"
            tooltip="Capture current view as tour step"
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
          <span>Enable tour</span>
        </label>

      {tour.enabled && (
        <div className="pe-tour-settings-grid">
          <label className="pe-label pe-label--inline">
            <input
              type="checkbox"
              checked={tour.autoPlay === true}
              onChange={(e) => updateTour({ autoPlay: e.target.checked })}
            />
            <span>Auto-play on load</span>
          </label>

          <label className="pe-label">
            <span>Loop mode</span>
            <select value={tour.loopMode ?? "none"} onChange={(e) => updateTour({ loopMode: e.target.value })}>
              <option value="none">No loop</option>
              <option value="loop">Loop</option>
              <option value="ping_pong">Ping-pong</option>
            </select>
          </label>
        </div>
      )}
      </EditorSection>

      <EditorSectionHeader meta={`${steps.length}/50`}>Steps</EditorSectionHeader>

      {steps.length === 0 && (
        <p className="pe-muted" style={{ fontSize: "12px", marginTop: "0.5rem" }}>
          Capture the current camera view to create a tour stop.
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
              <span className="pe-tour-step-title">{step.title || "Untitled step"}</span>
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
