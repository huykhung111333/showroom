import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { Raycaster, Vector3 } from "three";
import { computeHotspotFadeOpacity } from "./hotspotDistanceFade";
import { MARKER_OFFSET } from "./hotspotAnchors";
import { isBlockingHit } from "./occlusion";
import { resolveHotspotPinStyle } from "./hotspotPinStyle";

// The marker floats MARKER_OFFSET off its anchor surface (see
// hotspotAnchors.js), so the camera->marker ray almost always re-hits that
// same surface at roughly `distance - MARKER_OFFSET` (exactly that at normal
// incidence). The occlusion epsilon must clear this deliberate gap - plus a
// small margin for grazing angles - or the anchor surface reads as an
// occluder on every single hotspot, every frame.
const OCCLUSION_EPSILON = MARKER_OFFSET + 0.03;

// The scene has no BVH acceleration (three-mesh-bvh), so raycasting a large
// model is a per-triangle test across every mesh - expensive enough that
// doing it every frame, per pin, visibly tanks FPS once a few hotspots exist.
// Occlusion only needs to track the camera orbiting, not the render rate, so
// re-check on a timer instead of every frame.
const OCCLUSION_CHECK_INTERVAL_MS = 150;

// Shared hotspot marker for the editor and the viewer. An HTML overlay (drei
// <Html>) gives a crisp, constant on-screen size across models and a real DOM
// hit area, so clicks always register. The pulse/hover-grow styling lives in
// index.css (.pe-hotspot-pin / .pv-hotspot-pin); `:hover` there scales the dot
// up, so idle pins stay small and only enlarge on hover.
//
// Occlusion is a manual per-frame raycast (not drei's `occlude` prop): drei's
// occlude hides the pin behind ANY nearer hit with zero tolerance, which
// false-positives on curved/multi-surface models — the ray re-hits the same
// or an adjacent face the pin is offset from by a fraction of a unit, hiding
// pins that are actually in full view. `isBlockingHit`'s epsilon (shared with
// showroom's waypoint markers, see canvas/occlusion.js) fixes that.
//
// maxDistance (T4.2, "distance" visibilityRule mode) fades the pin out by
// camera distance. Opacity is written directly to the DOM node every frame
// via a ref, not React state, so orbiting the camera never re-renders React.
export function HotspotPin({ active = false, content = null, frameInterval = 1, label = "Hotspot", markerStyle, maxDistance = 0, onClick, onPointerDown, position, variant = "pe" }) {
  const prefix = variant === "pv" ? "pv-hotspot-pin" : "pe-hotspot-pin";
  const { className, cssVars } = resolveHotspotPinStyle(markerStyle);
  const buttonRef = useRef(null);
  const { camera, scene } = useThree();
  const markerPositionRef = useRef(new Vector3());
  const raycasterRef = useRef(new Raycaster());
  const rayDirectionRef = useRef(new Vector3());
  // Defaults to visible: a freshly-placed hotspot should show immediately,
  // not wait out the first throttle interval before its first occlusion check.
  const occludedRef = useRef(false);
  const lastOcclusionCheckMsRef = useRef(-Infinity);
  const frameRef = useRef(0);

  useFrame((state) => {
    if (!buttonRef.current) return;
    frameRef.current = (frameRef.current + 1) % Math.max(1, frameInterval);
    if (frameRef.current !== 0) return;
    markerPositionRef.current.set(position[0], position[1], position[2]);
    const distance = camera.position.distanceTo(markerPositionRef.current);
    const fadeOpacity = computeHotspotFadeOpacity(distance, maxDistance);

    if (fadeOpacity <= 0) {
      occludedRef.current = false;
    } else {
      const nowMs = state.clock.elapsedTime * 1000;
      if (nowMs - lastOcclusionCheckMsRef.current >= OCCLUSION_CHECK_INTERVAL_MS) {
        lastOcclusionCheckMsRef.current = nowMs;
        const raycaster = raycasterRef.current;
        const direction = rayDirectionRef.current.copy(markerPositionRef.current).sub(camera.position).normalize();
        raycaster.set(camera.position, direction);
        // Nothing past the marker itself can occlude it - capping `far` lets
        // three.js skip the (expensive, unaccelerated) per-triangle test for
        // meshes whose bounding sphere already falls beyond this distance.
        raycaster.far = distance;
        // Sprite.raycast() throws unless raycaster.camera is set (needed to
        // compute the sprite's billboard orientation) — harmless to set even
        // when the scene has none.
        raycaster.camera = camera;
        // Invisible helper meshes (e.g. the floor-placement click plane) must
        // not count as blocking geometry - and neither must any THREE.*Helper
        // (grid, axes, light gizmos, ...): every built-in helper class name
        // ends in "Helper", and Line/LineSegments raycasting (what GridHelper
        // is made of) uses a generous default pick threshold, so a grid
        // covering the floor reads as a near-constant occluder otherwise.
        const hit = raycaster.intersectObjects(scene.children, true)
          .find((candidate) => candidate.object.visible !== false && !candidate.object.type.endsWith("Helper"));
        occludedRef.current = isBlockingHit(distance, hit?.distance ?? null, OCCLUSION_EPSILON);
      }
    }

    const opacity = occludedRef.current ? 0 : fadeOpacity;
    buttonRef.current.style.opacity = String(opacity);
    buttonRef.current.style.pointerEvents = opacity === 0 ? "none" : "";
  });

  return (
    <Html position={position} center zIndexRange={[9, 0]}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        style={cssVars}
        className={`${prefix} ${className}${active ? " is-active" : ""}`}
        onPointerDown={(event) => {
          event.stopPropagation();
          onPointerDown?.();
        }}
        onClick={(event) => {
          event.stopPropagation();
          onClick?.();
        }}
      >
        <span className={`${prefix}__pulse`} aria-hidden="true" />
        <span className={`${prefix}__core`} aria-hidden="true">{content}</span>
        <span className={`${prefix}__spark`} aria-hidden="true" />
      </button>
    </Html>
  );
}
