import {
  Box,
  Grid3X3,
  MapPin,
  Navigation,
  Palette,
  Play,
  Plus,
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
  const canUndo = useProductEditorStore((s) => s._draftUndoStack.length > 0);
  const canRedo = useProductEditorStore((s) => s._draftRedoStack.length > 0);
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const undoHotspot = useProductEditorStore((s) => s.undoHotspot);
  const redoHotspot = useProductEditorStore((s) => s.redoHotspot);
  const canUndoHotspot = useProductEditorStore((s) => s._undoStack.length > 0);
  const canRedoHotspot = useProductEditorStore((s) => s._redoStack.length > 0);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const addTourStep = useProductEditorStore((s) => s.addTourStep);
  const replayIntro = useProductEditorStore((s) => s.replayIntro);
  const resetVariantPreview = useProductEditorStore((s) => s.resetVariantPreview);

  const tourSteps = draftConfig.tour?.steps ?? [];
  const introEnabled = draftConfig.introConfig?.enabled === true;
  const hasVariantPreview = Boolean(draftConfig.colors?.length || draftConfig.materials?.length);
  const hotspotLimitReached = hotspots.length >= 50;
  const tourLimitReached = tourSteps.length >= 50;

  function toggleGrid() {
    updateConfig({
      floorConfig: {
        ...(draftConfig.floorConfig ?? {}),
        showGrid: draftConfig.floorConfig?.showGrid === false,
      },
    });
  }

  return (
    <div className="pe-canvas-toolbar" role="toolbar" aria-label={t("canvasToolbar.ariaLabel")}>
      <button
        type="button"
        className="pe-canvas-tool"
        aria-label={t("canvasToolbar.undo")}
        title={t("canvasToolbar.undo")}
        disabled={!canUndo}
        onClick={undoDraft}
      >
        <Undo2 size={14} strokeWidth={1.75} />
      </button>
      <button
        type="button"
        className="pe-canvas-tool"
        aria-label={t("canvasToolbar.redo")}
        title={t("canvasToolbar.redo")}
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

      {editorMode === "hotspot" && (
        <>
          <div className="pe-canvas-tool-sep" />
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
          <button
            type="button"
            className="pe-canvas-tool"
            aria-label={t("canvasToolbar.undoHotspot")}
            title={t("canvasToolbar.undoHotspot")}
            disabled={!canUndoHotspot}
            onClick={undoHotspot}
          >
            <Undo2 size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="pe-canvas-tool"
            aria-label={t("canvasToolbar.redoHotspot")}
            title={t("canvasToolbar.redoHotspot")}
            disabled={!canRedoHotspot}
            onClick={redoHotspot}
          >
            <Redo2 size={14} strokeWidth={1.75} />
          </button>
        </>
      )}

      {editorMode === "tour" && (
        <>
          <div className="pe-canvas-tool-sep" />
          <button
            type="button"
            className="pe-canvas-tool pe-canvas-tool--wide"
            aria-label={t("canvasToolbar.captureTourStep")}
            title={currentCameraState ? t("canvasToolbar.captureTourStep") : t("canvasToolbar.moveCameraFirst")}
            disabled={tourLimitReached || !currentCameraState}
            onClick={() => addTourStep(currentCameraState)}
          >
            <Navigation size={14} strokeWidth={1.75} />
            <Plus size={12} strokeWidth={2} />
          </button>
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
  );
}
