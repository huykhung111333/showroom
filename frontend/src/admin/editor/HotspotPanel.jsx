import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Box, Copy, Eye, GripVertical, MapPin, Move, Redo2, Trash2, Undo2, X } from "lucide-react";
import { getAnchorLabel } from "../../canvas/hotspotAnchors";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorIconButton } from "./EditorIconButton";
import { HotspotForm } from "./HotspotForm";

export function HotspotPanel() {
  const { t } = useTranslation("editor");
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const removeHotspot = useProductEditorStore((s) => s.removeHotspot);
  const duplicateHotspot = useProductEditorStore((s) => s.duplicateHotspot);
  const movingHotspotLocalId = useProductEditorStore((s) => s.movingHotspotLocalId);
  const startMovingHotspot = useProductEditorStore((s) => s.startMovingHotspot);
  const stopMovingHotspot = useProductEditorStore((s) => s.stopMovingHotspot);
  const previewHotspot = useProductEditorStore((s) => s.previewHotspot);
  const reorderHotspots = useProductEditorStore((s) => s.reorderHotspots);
  const undoHotspot = useProductEditorStore((s) => s.undoHotspot);
  const redoHotspot = useProductEditorStore((s) => s.redoHotspot);
  const undoStack = useProductEditorStore((s) => s._undoStack);
  const redoStack = useProductEditorStore((s) => s._redoStack);
  const anchorStatus = useProductEditorStore((s) => s.hotspotAnchorStatus ?? {});
  const clickCounts = useProductEditorStore((s) => s.hotspotClickCounts ?? {});
  const isPlacing = placementMode !== "idle";
  const dragIndexRef = useRef(null);

  function handleDragStart(index) {
    dragIndexRef.current = index;
  }

  function handleDrop(index) {
    const from = dragIndexRef.current;
    if (from !== null && from !== index) {
      reorderHotspots(from, index);
    }
    dragIndexRef.current = null;
  }

  return (
    <div className="pe-hotspot-inspector">
      <div className="pe-hotspot-head">
        <div>
          <h3 className="pe-panel-title">{t("hotspotPanel.title")}</h3>
          <span>{hotspots.length}/50</span>
        </div>
        <div className="pe-hotspot-head__actions">
          <EditorIconButton aria-label={t("hotspotPanel.undo")} tooltip={t("hotspotPanel.undo")} disabled={undoStack.length === 0} onClick={undoHotspot}>
            <Undo2 size={14} strokeWidth={2} />
          </EditorIconButton>
          <EditorIconButton aria-label={t("hotspotPanel.redo")} tooltip={t("hotspotPanel.redo")} disabled={redoStack.length === 0} onClick={redoHotspot}>
            <Redo2 size={14} strokeWidth={2} />
          </EditorIconButton>
        </div>
      </div>

      <section className="pe-hotspot-group">
        <div className="pe-hotspot-group__header">
          <h3 className="pe-panel-title">{t("hotspotPanel.place")}</h3>
        </div>
        <div className="pe-hotspot-place-card">
          <button
            type="button"
            className={placementMode === "surface" ? "is-active" : ""}
            disabled={hotspots.length >= 50}
            onClick={() => setHotspotPlacementMode("surface")}
          >
            <MapPin size={14} strokeWidth={2} />
            <span>{t("hotspotPanel.model")}</span>
          </button>
          <button
            type="button"
            className={placementMode === "floor" ? "is-active" : ""}
            disabled={hotspots.length >= 50}
            onClick={() => setHotspotPlacementMode("floor")}
          >
            <Box size={14} strokeWidth={2} />
            <span>{t("hotspotPanel.floor")}</span>
          </button>
          {isPlacing && (
            <EditorIconButton aria-label={t("hotspotPanel.cancelPlacement")} tooltip={t("hotspotPanel.cancelPlacement")} onClick={() => setHotspotPlacementMode("idle")}>
              <X size={14} strokeWidth={2} />
            </EditorIconButton>
          )}
        </div>
        {isPlacing && (
          <p className="pe-hotspot-inline-hint">
            {placementMode === "surface" ? t("hotspotPanel.clickModelToCreate") : t("hotspotPanel.clickFloorToCreate")}
          </p>
        )}
      </section>

      <section className="pe-hotspot-group">
        <div className="pe-hotspot-group__header">
          <h3 className="pe-panel-title">{t("hotspotPanel.items")}</h3>
          <span>{hotspots.length}</span>
        </div>
        {hotspots.length === 0 ? (
          <p className="pe-hotspot-empty">{t("hotspotPanel.noHotspotsYet")}</p>
        ) : (
          <ul className="pe-hotspot-card-list">
            {hotspots.map((hotspot, index) => (
              <HotspotListItem
                anchorStatus={anchorStatus[hotspot.localId ?? hotspot.id]}
                clickCount={clickCounts[hotspot.localId ?? hotspot.id] ?? 0}
                hotspot={hotspot}
                index={index}
                key={hotspot.localId ?? hotspot.id}
                onDragStart={handleDragStart}
                onDrop={handleDrop}
                duplicateHotspot={duplicateHotspot}
                previewHotspot={previewHotspot}
                removeHotspot={removeHotspot}
                selectHotspot={selectHotspot}
                startMovingHotspot={startMovingHotspot}
                stopMovingHotspot={stopMovingHotspot}
                moving={movingHotspotLocalId === (hotspot.localId ?? hotspot.id)}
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

function HotspotListItem({ anchorStatus, clickCount, hotspot, index, onDragStart, onDrop, duplicateHotspot, previewHotspot, removeHotspot, selectHotspot, startMovingHotspot, stopMovingHotspot, moving, selected }) {
  const { t } = useTranslation("editor");
  const anchorLabel = getAnchorLabel(hotspot, anchorStatus);
  const hotspotId = hotspot.localId ?? hotspot.id;
  const title = hotspot.title || t("hotspotPanel.untitledHotspot");
  return (
    <li
      className={`pe-hotspot-card-item${selected ? " is-active" : ""}${moving ? " is-moving" : ""}${anchorStatus?.resolved === false ? " has-anchor-fallback" : ""}`}
      role="button"
      tabIndex={0}
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={() => onDrop(index)}
      onClick={() => selectHotspot(selected ? null : hotspotId)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectHotspot(selected ? null : hotspotId);
        }
      }}
    >
      <span className="pe-hotspot-card-handle" aria-hidden="true" title={t("hotspotPanel.dragToReorder")}>
        <GripVertical size={14} strokeWidth={2} />
      </span>
      <span className="pe-hotspot-card-index">{index + 1}</span>
      <span className="pe-hotspot-card-main">
        <strong>{title}</strong>
        <small>{t(resolveActionLabelKey(hotspot))} - {anchorLabel}</small>
      </span>
      {clickCount > 0 && (
        <span className="pe-hotspot-card-clicks" title={t("hotspotPanel.clickCount", { count: clickCount })}>
          {clickCount}
        </span>
      )}
      <div className="pe-hotspot-card-actions">
        <EditorIconButton
          aria-label={t("hotspotPanel.flyToHotspot")}
          tooltip={t("hotspotPanel.flyToHotspot")}
          onClick={(event) => {
            event.stopPropagation();
            previewHotspot(hotspotId, "focus");
          }}
        >
          <Eye size={14} strokeWidth={2} />
        </EditorIconButton>
        <EditorIconButton
          className={moving ? "is-active" : ""}
          aria-label={moving ? t("hotspotPanel.cancelMove") : t("hotspotPanel.moveHotspot")}
          tooltip={moving ? t("hotspotPanel.cancelMove") : t("hotspotPanel.moveHotspot")}
          onClick={(event) => {
            event.stopPropagation();
            if (moving) stopMovingHotspot();
            else startMovingHotspot(hotspotId);
          }}
        >
          <Move size={14} strokeWidth={2} />
        </EditorIconButton>
        <EditorIconButton
          aria-label={t("hotspotPanel.duplicateHotspot")}
          tooltip={t("hotspotPanel.duplicateHotspot")}
          onClick={(event) => {
            event.stopPropagation();
            duplicateHotspot(hotspotId);
          }}
        >
          <Copy size={14} strokeWidth={2} />
        </EditorIconButton>
        <EditorIconButton
          className="pe-hotspot-card-remove"
          aria-label={t("hotspotPanel.removeHotspot", { title: hotspot.title || t("hotspotPanel.hotspot") })}
          tooltip={t("hotspotPanel.removeHotspot", { title: hotspot.title || t("hotspotPanel.hotspot") })}
          tone="danger"
          onClick={(event) => {
            event.stopPropagation();
            removeHotspot(hotspotId);
          }}
        >
          <Trash2 size={14} strokeWidth={2} />
        </EditorIconButton>
      </div>
    </li>
  );
}

function resolveActionLabelKey(hotspot) {
  const rawType = hotspot.action?.type ?? hotspot.actionType ?? "show_panel";
  const type = rawType === "show_text" ? "show_panel" : rawType;
  return {
    show_panel: "hotspotPanel.actionLabels.panel",
    show_callout: "hotspotPanel.actionLabels.callout",
    open_url: "hotspotPanel.actionLabels.url",
    play_tour_step: "hotspotPanel.actionLabels.tour",
    toggle_variant: "hotspotPanel.actionLabels.variant",
    zoom_in: "hotspotPanel.actionLabels.focus",
    none: "hotspotPanel.actionLabels.none",
  }[type] ?? type;
}
