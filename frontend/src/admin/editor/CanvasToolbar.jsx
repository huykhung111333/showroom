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
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function CanvasToolbar() {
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
    <div className="pe-canvas-toolbar" role="toolbar" aria-label="Canvas controls">
      <button
        type="button"
        className="pe-canvas-tool"
        aria-label="Undo"
        title="Undo"
        disabled={!canUndo}
        onClick={undoDraft}
      >
        <Undo2 size={14} strokeWidth={1.75} />
      </button>
      <button
        type="button"
        className="pe-canvas-tool"
        aria-label="Redo"
        title="Redo"
        disabled={!canRedo}
        onClick={redoDraft}
      >
        <Redo2 size={14} strokeWidth={1.75} />
      </button>

      <div className="pe-canvas-tool-sep" />

      <button
        type="button"
        className={`pe-canvas-tool${draftConfig.floorConfig?.showGrid !== false ? " pe-canvas-tool--active" : ""}`}
        aria-label="Toggle grid"
        title="Toggle grid"
        onClick={toggleGrid}
      >
        <Grid3X3 size={14} strokeWidth={1.75} />
      </button>

      <button
        type="button"
        className="pe-canvas-tool"
        aria-label="Reset view"
        title="Reset view"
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
            aria-label="Place hotspot on model"
            title="Place hotspot on model"
            disabled={hotspotLimitReached}
            onClick={() => setHotspotPlacementMode("surface")}
          >
            <MapPin size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className={`pe-canvas-tool${placementMode === "floor" ? " pe-canvas-tool--active" : ""}`}
            aria-label="Place hotspot on floor"
            title="Place hotspot on floor"
            disabled={hotspotLimitReached}
            onClick={() => setHotspotPlacementMode("floor")}
          >
            <Box size={14} strokeWidth={1.75} />
          </button>
          {placementMode !== "idle" && (
            <button
              type="button"
              className="pe-canvas-tool"
              aria-label="Cancel hotspot placement"
              title="Cancel hotspot placement"
              onClick={() => setHotspotPlacementMode("idle")}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          )}
          <button
            type="button"
            className="pe-canvas-tool"
            aria-label="Undo hotspot"
            title="Undo hotspot"
            disabled={!canUndoHotspot}
            onClick={undoHotspot}
          >
            <Undo2 size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="pe-canvas-tool"
            aria-label="Redo hotspot"
            title="Redo hotspot"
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
            aria-label="Capture tour step from current view"
            title={currentCameraState ? "Capture tour step from current view" : "Move the camera before capturing a tour step"}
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
            aria-label="Play intro preview"
            title="Play intro preview"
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
            aria-label="Reset variant preview"
            title="Reset variant preview"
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
