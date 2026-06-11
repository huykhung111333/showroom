import { useShowroomStore } from "../stores/showroomStore";

const EMPTY_VARIANTS = [];

export function ProductConfigurator() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const selectedColorId = useShowroomStore((state) => state.selectedColorId);
  const selectedMaterialId = useShowroomStore(
    (state) => state.selectedMaterialId
  );
  const setSelectedColor = useShowroomStore((state) => state.setSelectedColor);
  const setSelectedMaterial = useShowroomStore(
    (state) => state.setSelectedMaterial
  );
  const colors = useShowroomStore(
    (state) => state.showroomConfig?.colors ?? EMPTY_VARIANTS,
  );
  const materials = useShowroomStore(
    (state) => state.showroomConfig?.materials ?? EMPTY_VARIANTS,
  );

  if (cameraMode === "walk" || isTourActive || isIntroActive) {
    return null;
  }

  return (
    <aside className="product-configurator" aria-label="Product configurator">
      <div className="configurator-section">
        <h2>Color</h2>
        <div className="color-options">
          {colors.map((variant) => (
            <button
              key={variant.id}
              className={selectedColorId === variant.id ? "is-active" : ""}
              type="button"
              aria-label={variant.name}
              aria-pressed={selectedColorId === variant.id}
              title={variant.name}
              onClick={() => setSelectedColor(variant.id)}
            >
              <span
                className="color-swatch"
                style={{ backgroundColor: variant.color }}
              />
            </button>
          ))}
        </div>
      </div>

      <div className="configurator-section">
        <h2>Material</h2>
        <div className="material-options">
          {materials.map((variant) => (
            <button
              key={variant.id}
              className={selectedMaterialId === variant.id ? "is-active" : ""}
              type="button"
              aria-pressed={selectedMaterialId === variant.id}
              onClick={() => setSelectedMaterial(variant.id)}
            >
              {variant.name}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
