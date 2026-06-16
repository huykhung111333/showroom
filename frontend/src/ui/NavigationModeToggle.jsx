import { Box, Eye, Move } from "lucide-react";
import { useShowroomStore } from "../stores/showroomStore";

const MODES = [
  {
    id: "orbit",
    label: "Product View",
    icon: Box,
    shortcut: "1",
  },
  {
    id: "studio",
    label: "Isolated View",
    icon: Eye,
    shortcut: "2",
  },
  {
    id: "walk",
    label: "WASD Walk",
    icon: Move,
    shortcut: "3",
  },
];

export function NavigationModeToggle() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const inModal = useShowroomStore((state) => state.inModal);
  const setCameraMode = useShowroomStore((state) => state.setCameraMode);
  const modes = inModal ? MODES.filter((mode) => mode.id !== "walk") : MODES;

  return (
    <div className="navigation-mode-toggle" role="group" aria-label="Navigation mode">
      {modes.map((mode) => (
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
          <mode.icon aria-hidden="true" />
          {mode.label}
          <span className="showroom-shortcut-badge" aria-hidden="true">{mode.shortcut}</span>
        </button>
      ))}
    </div>
  );
}
