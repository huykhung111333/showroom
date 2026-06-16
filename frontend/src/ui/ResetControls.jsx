import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { IconButton } from "../components/ui/IconButton";
import { useShowroomStore } from "../stores/showroomStore";

export function ResetControls({ compact = false }) {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const resetView = useShowroomStore((state) => state.resetView);
  const resetConfig = useShowroomStore((state) => state.resetConfig);

  if (isIntroActive) {
    return null;
  }

  if (compact) {
    return (
      <div className="reset-controls reset-controls--compact" aria-label="Reset controls">
        <IconButton
          type="button"
          aria-label="Reset view"
          tooltip="Reset view (R)"
          data-shortcut="R"
          variant="ghost"
          onClick={resetView}
        >
          <RotateCcw aria-hidden="true" />
        </IconButton>
        {cameraMode !== "walk" && !isTourActive && (
          <IconButton
            type="button"
            aria-label="Reset configuration"
            tooltip="Reset configuration (Shift+R)"
            data-shortcut="Shift+R"
            variant="ghost"
            onClick={resetConfig}
          >
            <SlidersHorizontal aria-hidden="true" />
          </IconButton>
        )}
      </div>
    );
  }

  return (
    <div className="reset-controls" aria-label="Reset controls">
      <button type="button" onClick={resetView}>
        Reset View
      </button>
      {cameraMode !== "walk" && !isTourActive && (
        <button type="button" onClick={resetConfig}>
          Reset Config
        </button>
      )}
    </div>
  );
}
