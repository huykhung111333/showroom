import { useShowroomStore } from "../stores/showroomStore";

const FALLBACK_INFO = {
  title: "Product Information",
  description: "Select a hotspot to inspect a product detail.",
};

export function ProductInfo() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const selectedHotspot = useShowroomStore((state) => state.selectedHotspot);
  const clearHotspot = useShowroomStore((state) => state.clearHotspot);
  const hotspot = useShowroomStore((state) =>
    state.showroomConfig?.hotspots.find(
      (item) => item.id === state.selectedHotspot,
    ),
  );
  const info = hotspot ?? FALLBACK_INFO;

  if (cameraMode === "walk" || isTourActive || isIntroActive) {
    return null;
  }

  return (
    <aside className="product-info" aria-live="polite">
      {selectedHotspot && (
        <button
          className="product-info-close"
          type="button"
          aria-label="Close product information"
          onClick={clearHotspot}
        >
          x
        </button>
      )}
      <h2>{info.title}</h2>
      <p>{info.description}</p>
    </aside>
  );
}
