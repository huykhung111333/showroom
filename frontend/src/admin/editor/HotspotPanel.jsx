import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { HotspotForm } from "./HotspotForm";

export function HotspotPanel() {
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);
  const undoHotspot = useProductEditorStore((s) => s.undoHotspot);
  const redoHotspot = useProductEditorStore((s) => s.redoHotspot);
  const undoStack = useProductEditorStore((s) => s._undoStack);
  const redoStack = useProductEditorStore((s) => s._redoStack);

  return (
    <div className="pe-panel">
      <div className="pe-hotspot-toolbar">
        <h3 className="pe-panel-title" style={{ margin: 0 }}>
          Hotspots ({hotspots.length}/50)
        </h3>
        <div style={{ display: "flex", gap: "0.375rem" }}>
          <button
            type="button"
            title="Undo"
            disabled={undoStack.length === 0}
            onClick={undoHotspot}
          >
            ↩
          </button>
          <button
            type="button"
            title="Redo"
            disabled={redoStack.length === 0}
            onClick={redoHotspot}
          >
            ↪
          </button>
        </div>
      </div>

      {hotspots.length === 0 && (
        <p className="pe-muted" style={{ marginTop: "0.75rem" }}>
          Click on the 3D model to place a hotspot.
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
              <span className="pe-hotspot-title">{hs.title || "Untitled hotspot"}</span>
            </li>
          ))}
        </ul>
      )}

      {selectedId && <HotspotForm localId={selectedId} />}
    </div>
  );
}
