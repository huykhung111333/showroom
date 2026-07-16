import {
  Box,
  Grid3X3,
  MapPin,
  Maximize2,
  Minimize2,
  MousePointer2,
  Palette,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function CanvasToolbar() {
  const { t } = useTranslation("editor");
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const resetCamera = useProductEditorStore((s) => s.resetCamera);
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const undoDraft = useProductEditorStore((s) => s.undoDraft);
  const redoDraft = useProductEditorStore((s) => s.redoDraft);
  const undoEntry = useProductEditorStore((s) => s._draftUndoStack.at(-1));
  const redoEntry = useProductEditorStore((s) => s._draftRedoStack[0]);
  const canUndo = Boolean(undoEntry);
  const canRedo = Boolean(redoEntry);
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const movingHotspotLocalId = useProductEditorStore((s) => s.movingHotspotLocalId);
  const stopMovingHotspot = useProductEditorStore((s) => s.stopMovingHotspot);
  const replayIntro = useProductEditorStore((s) => s.replayIntro);
  const resetVariantPreview = useProductEditorStore((s) => s.resetVariantPreview);
  const canvasFocusMode = useProductEditorStore((s) => s.canvasFocusMode);
  const toggleCanvasFocusMode = useProductEditorStore((s) => s.toggleCanvasFocusMode);

  const introEnabled = draftConfig.introConfig?.enabled === true;
  const hasVariantPreview = Boolean(draftConfig.colors?.length || draftConfig.materials?.length);
  const hotspotLimitReached = hotspots.length >= 50;
  const undoTitle = t("canvasToolbar.undoAction", { action: t(undoEntry?.label ?? "history.editProduct") });
  const redoTitle = t("canvasToolbar.redoAction", { action: t(redoEntry?.label ?? "history.editProduct") });
  const activeToolInstruction = movingHotspotLocalId
    ? t("canvasToolbar.moveAnnotationInstruction")
    : placementMode === "surface"
      ? t("canvasToolbar.surfaceInstruction")
      : placementMode === "floor"
        ? t("canvasToolbar.floorInstruction")
        : null;

  function toggleGrid() {
    updateConfig({
      floorConfig: {
        ...(draftConfig.floorConfig ?? {}),
        showGrid: draftConfig.floorConfig?.showGrid === false,
      },
    });
  }

  function selectTool() {
    setHotspotPlacementMode("idle");
    stopMovingHotspot();
  }

  return (
    <>
    <div className="pe-canvas-toolbar" role="toolbar" aria-label={t("canvasToolbar.ariaLabel")}>
      <button
        type="button"
        className="pe-canvas-tool"
        aria-label={undoTitle}
        title={undoTitle}
        disabled={!canUndo}
        onClick={undoDraft}
      >
        <Undo2 size={14} strokeWidth={1.75} />
      </button>
      <button
        type="button"
        className="pe-canvas-tool"
        aria-label={redoTitle}
        title={redoTitle}
        disabled={!canRedo}
        onClick={redoDraft}
      >
        <Redo2 size={14} strokeWidth={1.75} />
      </button>

      <div className="pe-canvas-tool-sep" />

      <button
        type="button"
        className={`pe-canvas-tool${draftConfig.floorConfig?.showGrid !== false ? " pe-canvas-tool--active" : ""}`}
        aria-label={t("canvasToolbar.toggleGrid")}
        title={t("canvasToolbar.toggleGrid")}
        onClick={toggleGrid}
      >
        <Grid3X3 size={14} strokeWidth={1.75} />
      </button>

      <button
        type="button"
        className="pe-canvas-tool"
        aria-label={t("canvasToolbar.resetView")}
        title={t("canvasToolbar.resetView")}
        onClick={resetCamera}
      >
        <RotateCcw size={14} strokeWidth={1.75} />
      </button>

      <button
        type="button"
        className={`pe-canvas-tool${canvasFocusMode ? " pe-canvas-tool--active" : ""}`}
        aria-label={canvasFocusMode ? t("canvasToolbar.exitFocusCanvas") : t("canvasToolbar.focusCanvas")}
        title={canvasFocusMode ? t("canvasToolbar.exitFocusCanvas") : t("canvasToolbar.focusCanvas")}
        onClick={toggleCanvasFocusMode}
      >
        {canvasFocusMode ? <Minimize2 size={14} strokeWidth={1.75} /> : <Maximize2 size={14} strokeWidth={1.75} />}
      </button>

      {editorMode === "hotspot" && (
        <>
          <div className="pe-canvas-tool-sep" />
          <button
            type="button"
            className={`pe-canvas-tool${placementMode === "idle" && !movingHotspotLocalId ? " pe-canvas-tool--active" : ""}`}
            aria-label={t("canvasToolbar.selectTool")}
            title={t("canvasToolbar.selectTool")}
            onClick={selectTool}
          >
            <MousePointer2 size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className={`pe-canvas-tool${placementMode === "surface" ? " pe-canvas-tool--active" : ""}`}
            aria-label={t("canvasToolbar.placeHotspotOnModel")}
            title={t("canvasToolbar.placeHotspotOnModel")}
            disabled={hotspotLimitReached}
            onClick={() => setHotspotPlacementMode("surface")}
          >
            <MapPin size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className={`pe-canvas-tool${placementMode === "floor" ? " pe-canvas-tool--active" : ""}`}
            aria-label={t("canvasToolbar.placeHotspotOnFloor")}
            title={t("canvasToolbar.placeHotspotOnFloor")}
            disabled={hotspotLimitReached}
            onClick={() => setHotspotPlacementMode("floor")}
          >
            <Box size={14} strokeWidth={1.75} />
          </button>
          {placementMode !== "idle" && (
            <button
              type="button"
              className="pe-canvas-tool"
              aria-label={t("canvasToolbar.cancelHotspotPlacement")}
              title={t("canvasToolbar.cancelHotspotPlacement")}
              onClick={() => setHotspotPlacementMode("idle")}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          )}
        </>
      )}

      {editorMode === "intro" && (
        <>
          <div className="pe-canvas-tool-sep" />
          <button
            type="button"
            className="pe-canvas-tool"
            aria-label={t("canvasToolbar.playIntroPreview")}
            title={t("canvasToolbar.playIntroPreview")}
            disabled={!introEnabled}
            onClick={replayIntro}
          >
            <Play size={14} strokeWidth={1.75} />
          </button>
        </>
      )}

      {editorMode === "variants" && (
        <>
          <div className="pe-canvas-tool-sep" />
          <button
            type="button"
            className="pe-canvas-tool"
            aria-label={t("canvasToolbar.resetVariantPreview")}
            title={t("canvasToolbar.resetVariantPreview")}
            disabled={!hasVariantPreview}
            onClick={resetVariantPreview}
          >
            <Palette size={14} strokeWidth={1.75} />
          </button>
        </>
      )}
    </div>
    {editorMode === "hotspot" && activeToolInstruction && (
      <div className="pe-active-tool-context" role="status">
        <span>{activeToolInstruction}</span>
        <button type="button" onClick={selectTool}>{t("canvasToolbar.cancelTool")}</button>
      </div>
    )}
    </>
  );
}
