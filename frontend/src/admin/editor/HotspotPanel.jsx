import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { HotspotForm } from "./HotspotForm";

export function HotspotPanel() {
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const removeHotspot = useProductEditorStore((s) => s.removeHotspot);
  const undoHotspot = useProductEditorStore((s) => s.undoHotspot);
  const redoHotspot = useProductEditorStore((s) => s.redoHotspot);
  const undoStack = useProductEditorStore((s) => s._undoStack);
  const redoStack = useProductEditorStore((s) => s._redoStack);
  const isPlacing = placementMode !== "idle";

  return (
    <div className="pe-panel pe-hotspot-panel">
      <div className="pe-hotspot-toolbar">
        <h3 className="pe-panel-title" style={{ margin: 0 }}>
          Hotspots ({hotspots.length}/50)
        </h3>
        <div className="pe-hotspot-history">
          <button type="button" title="Undo" disabled={undoStack.length === 0} onClick={undoHotspot}>Undo</button>
          <button type="button" title="Redo" disabled={redoStack.length === 0} onClick={redoHotspot}>Redo</button>
        </div>
      </div>

      <div className="pe-hotspot-placement">
        <button
          type="button"
          className={`pe-hotspot-place-primary${placementMode === "surface" ? " is-active" : ""}`}
          onClick={() => setHotspotPlacementMode("surface")}
          disabled={hotspots.length >= 50}
        >
          Place on model
        </button>
        <div className="pe-hotspot-placement-secondary">
          <button
            type="button"
            className={placementMode === "floor" ? "is-active" : ""}
            onClick={() => setHotspotPlacementMode("floor")}
            disabled={hotspots.length >= 50}
          >
            Place on floor
          </button>
          {isPlacing && (
            <button type="button" onClick={() => setHotspotPlacementMode("idle")}>
              Cancel placement
            </button>
          )}
        </div>
      </div>

      {isPlacing && (
        <div className="pe-hotspot-placement-hint">
          <strong>Placement active</strong>
          <span>
            {placementMode === "surface"
              ? "Next click on the model creates one hotspot."
              : "Next click on the floor creates one hotspot."}
          </span>
        </div>
      )}

      {hotspots.length === 0 && !isPlacing && (
        <p className="pe-muted" style={{ marginTop: "0.75rem" }}>
          Use Place on model to create a hotspot intentionally.
        </p>
      )}

      {hotspots.length > 0 && (
        <ul className="pe-hotspot-list">
          {hotspots.map((hs, i) => (
            <li
              key={hs.localId}
              className={`pe-hotspot-item${selectedId === hs.localId ? " pe-hotspot-item--active" : ""}`}
              onClick={() => selectHotspot(selectedId === hs.localId ? null : hs.localId)}
            >
              <span className="pe-hotspot-index">{i + 1}</span>
              <span className="pe-hotspot-main">
                <span className="pe-hotspot-title">{hs.title || "Untitled hotspot"}</span>
                <span className="pe-hotspot-meta">{resolveActionLabel(hs)}</span>
              </span>
              <button
                type="button"
                className="pe-hotspot-item-remove"
                aria-label={`Remove ${hs.title || "hotspot"}`}
                onClick={(event) => {
                  event.stopPropagation();
                  removeHotspot(hs.localId);
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {selectedId && <HotspotForm localId={selectedId} />}
    </div>
  );
}

function resolveActionLabel(hotspot) {
  const rawType = hotspot.action?.type ?? hotspot.actionType ?? "show_panel";
  const type = rawType === "show_text" ? "show_panel" : rawType;
  return {
    show_panel: "Panel",
    show_callout: "Callout",
    open_url: "URL",
    play_tour_step: "Tour",
    toggle_variant: "Variant",
    zoom_in: "Focus",
    none: "None",
  }[type] ?? type;
}
