import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Box, GripVertical, MapPin, Move, Play, Redo2, Trash2, Undo2, X } from "lucide-react";
import { getAnchorLabel } from "../../canvas/hotspotAnchors";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorIconButton } from "./EditorIconButton";

export function HotspotPanel() {
  const { t } = useTranslation("editor");
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const hotspotNavigation = useProductEditorStore((s) => s.draftConfig.hotspotNavigation ?? { enabled: false, showNumbers: true });
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const removeHotspot = useProductEditorStore((s) => s.removeHotspot);
  const movingHotspotLocalId = useProductEditorStore((s) => s.movingHotspotLocalId);
  const startMovingHotspot = useProductEditorStore((s) => s.startMovingHotspot);
  const stopMovingHotspot = useProductEditorStore((s) => s.stopMovingHotspot);
  const previewHotspot = useProductEditorStore((s) => s.previewHotspot);
  const reorderHotspots = useProductEditorStore((s) => s.reorderHotspots);
  const undoHotspot = useProductEditorStore((s) => s.undoHotspot);
  const redoHotspot = useProductEditorStore((s) => s.redoHotspot);
  const undoStack = useProductEditorStore((s) => s._undoStack);
  const redoStack = useProductEditorStore((s) => s._redoStack);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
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
          <h3 className="pe-panel-title">{t("hotspotPanel.navigation")}</h3>
          <EditorIconButton
            aria-label={t("hotspotPanel.previewNavigation")}
            disabled={!hotspotNavigation.enabled || hotspots.length === 0}
            onClick={() => setEditorMode("preview")}
            tooltip={t("hotspotPanel.previewNavigation")}
          >
            <Play size={14} strokeWidth={2} />
          </EditorIconButton>
        </div>
        <label className="pe-hotspot-edit-toggle">
          <input
            checked={hotspotNavigation.enabled === true}
            onChange={(event) => updateConfig({ hotspotNavigation: { ...hotspotNavigation, enabled: event.target.checked } })}
            type="checkbox"
          />
          <span>{t("hotspotPanel.enableNavigation")}</span>
        </label>
        <label className="pe-hotspot-edit-toggle">
          <input
            checked={hotspotNavigation.showNumbers !== false}
            disabled={!hotspotNavigation.enabled}
            onChange={(event) => updateConfig({ hotspotNavigation: { ...hotspotNavigation, showNumbers: event.target.checked } })}
            type="checkbox"
          />
          <span>{t("hotspotPanel.showNumbers")}</span>
        </label>
        <p className="pe-hotspot-inline-hint">{t("hotspotPanel.navigationHint")}</p>
      </section>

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
    </div>
  );
}

function HotspotListItem({ anchorStatus, clickCount, hotspot, index, onDragStart, onDrop, previewHotspot, removeHotspot, selectHotspot, startMovingHotspot, stopMovingHotspot, moving, selected }) {
  const { t } = useTranslation("editor");
  const anchorLabel = getAnchorLabel(hotspot, anchorStatus);
  const hotspotId = hotspot.localId ?? hotspot.id;
  const title = hotspot.title || t("hotspotPanel.untitledHotspot");
  const markerColor = getHotspotMarkerColor(hotspot);
  const markerStyle = markerColor
    ? { "--hotspot-card-color": markerColor, "--hotspot-card-text": getContrastTextColor(markerColor) }
    : undefined;

  function activateHotspot() {
    if (!selected) {
      previewHotspot(hotspotId, "focus");
    }
    selectHotspot(hotspotId);
  }

  return (
    <li
      className={`pe-hotspot-card-item${selected ? " is-active" : ""}${moving ? " is-moving" : ""}${anchorStatus?.resolved === false ? " has-anchor-fallback" : ""}`}
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={() => onDrop(index)}
    >
      <button
        type="button"
        className="pe-hotspot-card-select"
        aria-pressed={selected}
        onClick={activateHotspot}
      >
        <span className="pe-hotspot-card-handle" aria-hidden="true" title={t("hotspotPanel.dragToReorder")}>
          <GripVertical size={14} strokeWidth={2} />
        </span>
        <span className="pe-hotspot-card-index" style={markerStyle}>{index + 1}</span>
        <span className="pe-hotspot-card-main">
          <strong>{title}</strong>
          <small>{t(resolveActionLabelKey(hotspot))} - {anchorLabel}</small>
        </span>
        {clickCount > 0 && (
          <span
            aria-label={t("hotspotPanel.clickCount", { count: clickCount })}
            className="pe-hotspot-card-clicks"
            title={t("hotspotPanel.clickCount", { count: clickCount })}
          >
            {clickCount}
          </span>
        )}
      </button>
      <div className="pe-hotspot-card-actions">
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

function getHotspotMarkerColor(hotspot) {
  const color = hotspot?.marker?.style?.color;
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color ?? "") ? color : null;
}

function getContrastTextColor(hex) {
  const full = hex.length === 4
    ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
    : hex;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#111827" : "#ffffff";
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
