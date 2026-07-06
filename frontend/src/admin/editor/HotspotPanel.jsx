import { Box, MapPin, Redo2, Trash2, Undo2, X } from "lucide-react";
import { getAnchorLabel } from "../../canvas/hotspotAnchors";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorIconButton } from "./EditorIconButton";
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
  const anchorStatus = useProductEditorStore((s) => s.hotspotAnchorStatus ?? {});
  const isPlacing = placementMode !== "idle";

  return (
    <div className="pe-hotspot-inspector">
      <div className="pe-hotspot-head">
        <div>
          <h3 className="pe-panel-title">Hotspots</h3>
          <span>{hotspots.length}/50</span>
        </div>
        <div className="pe-hotspot-head__actions">
          <EditorIconButton aria-label="Undo hotspot change" tooltip="Undo hotspot change" disabled={undoStack.length === 0} onClick={undoHotspot}>
            <Undo2 size={14} strokeWidth={2} />
          </EditorIconButton>
          <EditorIconButton aria-label="Redo hotspot change" tooltip="Redo hotspot change" disabled={redoStack.length === 0} onClick={redoHotspot}>
            <Redo2 size={14} strokeWidth={2} />
          </EditorIconButton>
        </div>
      </div>

      <section className="pe-hotspot-group">
        <div className="pe-hotspot-group__header">
          <h3 className="pe-panel-title">Place</h3>
        </div>
        <div className="pe-hotspot-place-card">
          <button
            type="button"
            className={placementMode === "surface" ? "is-active" : ""}
            disabled={hotspots.length >= 50}
            onClick={() => setHotspotPlacementMode("surface")}
          >
            <MapPin size={14} strokeWidth={2} />
            <span>Model</span>
          </button>
          <button
            type="button"
            className={placementMode === "floor" ? "is-active" : ""}
            disabled={hotspots.length >= 50}
            onClick={() => setHotspotPlacementMode("floor")}
          >
            <Box size={14} strokeWidth={2} />
            <span>Floor</span>
          </button>
          {isPlacing && (
            <EditorIconButton aria-label="Cancel hotspot placement" tooltip="Cancel hotspot placement" onClick={() => setHotspotPlacementMode("idle")}>
              <X size={14} strokeWidth={2} />
            </EditorIconButton>
          )}
        </div>
        {isPlacing && (
          <p className="pe-hotspot-inline-hint">
            {placementMode === "surface" ? "Click model to create." : "Click floor to create."}
          </p>
        )}
      </section>

      <section className="pe-hotspot-group">
        <div className="pe-hotspot-group__header">
          <h3 className="pe-panel-title">Items</h3>
          <span>{hotspots.length}</span>
        </div>
        {hotspots.length === 0 ? (
          <p className="pe-hotspot-empty">No hotspots yet.</p>
        ) : (
          <ul className="pe-hotspot-card-list">
            {hotspots.map((hotspot, index) => (
              <HotspotListItem
                anchorStatus={anchorStatus[hotspot.localId ?? hotspot.id]}
                hotspot={hotspot}
                index={index}
                key={hotspot.localId ?? hotspot.id}
                removeHotspot={removeHotspot}
                selectHotspot={selectHotspot}
                selected={selectedId === (hotspot.localId ?? hotspot.id)}
              />
            ))}
          </ul>
        )}
      </section>

      {selectedId && <HotspotForm localId={selectedId} />}
    </div>
  );
}

function HotspotListItem({ anchorStatus, hotspot, index, removeHotspot, selectHotspot, selected }) {
  const anchorLabel = getAnchorLabel(hotspot, anchorStatus);
  const hotspotId = hotspot.localId ?? hotspot.id;
  return (
    <li
      className={`pe-hotspot-card-item${selected ? " is-active" : ""}${anchorStatus?.resolved === false ? " has-anchor-fallback" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => selectHotspot(selected ? null : hotspotId)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectHotspot(selected ? null : hotspotId);
        }
      }}
    >
      <span className="pe-hotspot-card-index">{index + 1}</span>
      <span className="pe-hotspot-card-main">
        <strong>{hotspot.title || "Untitled hotspot"}</strong>
        <small>{resolveActionLabel(hotspot)} - {anchorLabel}</small>
      </span>
      <EditorIconButton
        className="pe-hotspot-card-remove"
        aria-label={`Remove ${hotspot.title || "hotspot"}`}
        tooltip={`Remove ${hotspot.title || "hotspot"}`}
        tone="danger"
        onClick={(event) => {
          event.stopPropagation();
          removeHotspot(hotspotId);
        }}
      >
        <Trash2 size={14} strokeWidth={2} />
      </EditorIconButton>
    </li>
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
