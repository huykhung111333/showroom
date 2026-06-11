import { useShowroomStore } from "../stores/showroomStore";

export function HotspotVisibilityToggle() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const hotspotsVisible = useShowroomStore((state) => state.hotspotsVisible);
  const toggleHotspots = useShowroomStore((state) => state.toggleHotspots);

  if (cameraMode === "walk" || isTourActive || isIntroActive) {
    return null;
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
