import { Eye, EyeOff } from "lucide-react";
import { IconButton } from "../components/ui/IconButton";
import { useShowroomStore } from "../stores/showroomStore";

export function HotspotVisibilityToggle({ compact = false }) {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const hotspotsVisible = useShowroomStore((state) => state.hotspotsVisible);
  const toggleHotspots = useShowroomStore((state) => state.toggleHotspots);

  if (cameraMode === "walk" || isTourActive || isIntroActive) {
    return null;
  }

  if (compact) {
    return (
      <IconButton
        className="hotspot-visibility-toggle hotspot-visibility-toggle--compact"
        type="button"
        aria-label={hotspotsVisible ? "Hide hotspots" : "Show hotspots"}
        aria-pressed={hotspotsVisible}
        tooltip={hotspotsVisible ? "Hide hotspots (H)" : "Show hotspots (H)"}
        data-shortcut="H"
        variant="ghost"
        onClick={toggleHotspots}
      >
        {hotspotsVisible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </IconButton>
    );
  }

  return (
    <button
      className="hotspot-visibility-toggle"
      type="button"
      aria-pressed={hotspotsVisible}
      onClick={toggleHotspots}
    >
      {hotspotsVisible ? "Hide Hotspots" : "Show Hotspots"}
    </button>
  );
}
