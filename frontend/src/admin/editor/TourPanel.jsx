import { useRef } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { TourStepForm } from "./TourStepForm";

export function TourPanel() {
  const tour = useProductEditorStore((s) => s.draftConfig.tour ?? { enabled: false, autoPlay: false, loopMode: "none", steps: [] });
  const selectedId = useProductEditorStore((s) => s.selectedTourStepLocalId);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const addTourStep = useProductEditorStore((s) => s.addTourStep);
  const reorderTourSteps = useProductEditorStore((s) => s.reorderTourSteps);
  const selectTourStep = useProductEditorStore((s) => s.selectTourStep);

  const steps = tour.steps ?? [];
  const dragIndexRef = useRef(null);

  function updateTour(patch) {
    updateConfig({ tour: { ...tour, ...patch } });
  }

  function handleCaptureCurrent() {
    // In Phase 4, we call addTourStep with null camera state; Phase P4-T3 wires actual camera state
    addTourStep(null);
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
    <div className="pe-panel">
      {/* Tour settings */}
      <h3 className="pe-panel-title">Tour Guide</h3>
      <label className="pe-label pe-label--inline">
        <input
          type="checkbox"
          checked={tour.enabled === true}
          onChange={(e) => updateTour({ enabled: e.target.checked })}
        />
        <span>Enable tour</span>
      </label>

      {tour.enabled && (
        <>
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
        </>
      )}

      {/* Steps */}
      <div className="pe-tour-header">
        <span className="pe-muted" style={{ fontSize: "11px" }}>Steps ({steps.length}/50)</span>
        <button type="button" onClick={handleCaptureCurrent} disabled={steps.length >= 50}>
          + Add step
        </button>
      </div>

      {steps.length === 0 && (
        <p className="pe-muted" style={{ fontSize: "12px", marginTop: "0.5rem" }}>
          Click "+ Add step" to capture the current camera view as a tour stop.
        </p>
      )}

      <ul className="pe-tour-list">
        {steps.map((step, i) => (
          <li
            key={step.localId}
            className={`pe-tour-step${selectedId === step.localId ? " pe-tour-step--active" : ""}`}
            draggable
            onDragStart={() => handleDragStart(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(i)}
            onClick={() => selectTourStep(selectedId === step.localId ? null : step.localId)}
          >
            <span className="pe-tour-step-num">{i + 1}</span>
            <span className="pe-tour-step-title">{step.title || "Untitled step"}</span>
            <span className="pe-muted" style={{ fontSize: "10px", flexShrink: 0 }}>
              {step.duration}ms
            </span>
          </li>
        ))}
      </ul>

      {selectedId && <TourStepForm localId={selectedId} />}
    </div>
  );
}
