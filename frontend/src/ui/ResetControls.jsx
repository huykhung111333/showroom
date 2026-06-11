import { useShowroomStore } from "../stores/showroomStore";

export function ResetControls() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const resetView = useShowroomStore((state) => state.resetView);
  const resetConfig = useShowroomStore((state) => state.resetConfig);

  if (isIntroActive) {
    return null;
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
