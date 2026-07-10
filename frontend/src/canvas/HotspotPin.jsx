import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { Vector3 } from "three";
import { computeHotspotFadeOpacity } from "./hotspotDistanceFade";
import { resolveHotspotPinStyle } from "./hotspotPinStyle";

// Shared hotspot marker for the editor and the viewer. An HTML overlay (drei
// <Html>) gives a crisp, constant on-screen size across models and a real DOM
// hit area, so clicks always register. `occlude` hides the pin behind geometry,
// replacing the old per-click full-scene raycast. The pulse/hover-grow styling
// lives in index.css (.pe-hotspot-pin / .pv-hotspot-pin); `:hover` there scales
// the dot up, so idle pins stay small and only enlarge on hover.
//
// maxDistance (T4.2, "distance" visibilityRule mode) fades the pin out by
// camera distance. Opacity is written directly to the DOM node every frame
// via a ref, not React state, so orbiting the camera never re-renders React.
export function HotspotPin({ active = false, label = "Hotspot", markerStyle, maxDistance = 0, onClick, position, variant = "pe" }) {
  const prefix = variant === "pv" ? "pv-hotspot-pin" : "pe-hotspot-pin";
  const { className, cssVars } = resolveHotspotPinStyle(markerStyle);
  const buttonRef = useRef(null);
  const { camera } = useThree();
  const markerPositionRef = useRef(new Vector3());

  useFrame(() => {
    if (!(maxDistance > 0) || !buttonRef.current) return;
    markerPositionRef.current.set(position[0], position[1], position[2]);
    const distance = camera.position.distanceTo(markerPositionRef.current);
    buttonRef.current.style.opacity = String(computeHotspotFadeOpacity(distance, maxDistance));
  });

  return (
    <Html position={position} center occlude>
      <button
        ref={buttonRef}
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
