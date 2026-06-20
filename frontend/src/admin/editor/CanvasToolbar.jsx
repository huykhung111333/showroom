import { useEffect, useState } from "react";
import { Eye, EyeOff, Maximize2, Minimize2, RotateCcw } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function CanvasToolbar() {
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const resetCamera = useProductEditorStore((s) => s.resetCamera);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(!!document.fullscreenElement);
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  function togglePreview() {
    setEditorMode(editorMode === "preview" ? "settings" : "preview");
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.querySelector(".pe-shell")?.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  }

  const isPreviewing = editorMode === "preview";

  return (
    <div className="pe-canvas-toolbar" role="toolbar" aria-label="Canvas controls">
      <button
        type="button"
        className={`pe-canvas-tool${isPreviewing ? " pe-canvas-tool--active" : ""}`}
        title={isPreviewing ? "Exit preview (P)" : "Preview mode (P)"}
        onClick={togglePreview}
      >
        {isPreviewing ? <EyeOff size={14} strokeWidth={1.75} /> : <Eye size={14} strokeWidth={1.75} />}
      </button>

      <div className="pe-canvas-tool-sep" />

      <button
        type="button"
        className="pe-canvas-tool"
        title="Reset camera view"
        onClick={resetCamera}
      >
        <RotateCcw size={14} strokeWidth={1.75} />
      </button>

      <button
        type="button"
        className="pe-canvas-tool"
        title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
        onClick={toggleFullscreen}
      >
        {isFullscreen ? <Minimize2 size={14} strokeWidth={1.75} /> : <Maximize2 size={14} strokeWidth={1.75} />}
      </button>
    </div>
  );
}
