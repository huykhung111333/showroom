import { Html } from "@react-three/drei";
import { resolveHotspotPinStyle } from "./hotspotPinStyle";

// Shared hotspot marker for the editor and the viewer. An HTML overlay (drei
// <Html>) gives a crisp, constant on-screen size across models and a real DOM
// hit area, so clicks always register. `occlude` hides the pin behind geometry,
// replacing the old per-click full-scene raycast. The pulse/hover-grow styling
// lives in index.css (.pe-hotspot-pin / .pv-hotspot-pin); `:hover` there scales
// the dot up, so idle pins stay small and only enlarge on hover.
export function HotspotPin({ active = false, label = "Hotspot", markerStyle, onClick, position, variant = "pe" }) {
  const prefix = variant === "pv" ? "pv-hotspot-pin" : "pe-hotspot-pin";
  const { className, cssVars } = resolveHotspotPinStyle(markerStyle);
  return (
    <Html position={position} center occlude>
      <button
        type="button"
        aria-label={label}
        style={cssVars}
        className={`${prefix} ${className}${active ? " is-active" : ""}`}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onClick?.();
        }}
      >
        <span className={`${prefix}__pulse`} aria-hidden="true" />
        <span className={`${prefix}__core`} aria-hidden="true" />
        <span className={`${prefix}__spark`} aria-hidden="true" />
      </button>
    </Html>
  );
}
