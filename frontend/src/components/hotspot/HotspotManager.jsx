import { useShowroomStore } from "../../stores/showroomStore";
import { Hotspot } from "./Hotspot";

const EMPTY_HOTSPOTS = [];

export function HotspotManager() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const hotspotsVisible = useShowroomStore((state) => state.hotspotsVisible);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const hotspots = useShowroomStore(
    (state) => state.showroomConfig?.hotspots ?? EMPTY_HOTSPOTS,
  );

  if (
    cameraMode === "walk" ||
    cameraMode === "studio" ||
    isIntroActive ||
    !hotspotsVisible ||
    hotspots.length === 0
  ) {
    return null;
  }

  return (
    <>
      {hotspots.map((hotspot) => (
        <Hotspot key={hotspot.id} hotspot={hotspot} />
      ))}
    </>
  );
}
