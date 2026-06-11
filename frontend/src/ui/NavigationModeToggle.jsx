import { useShowroomStore } from "../stores/showroomStore";

const MODES = [
  {
    id: "orbit",
    label: "Product View",
  },
  {
    id: "walk",
    label: "WASD Walk",
  },
];

export function NavigationModeToggle() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const setCameraMode = useShowroomStore((state) => state.setCameraMode);

  return (
    <div className="navigation-mode-toggle" role="group" aria-label="Navigation mode">
      {MODES.map((mode) => (
        <button
          key={mode.id}
          className={
            cameraMode === mode.id || (mode.id === "orbit" && cameraMode === "focus")
              ? "is-active"
              : ""
          }
          type="button"
          disabled={isIntroActive}
          aria-pressed={
            cameraMode === mode.id || (mode.id === "orbit" && cameraMode === "focus")
          }
          onClick={() => setCameraMode(mode.id)}
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}
