import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { resolveIntroConfig } from "./introPresets";

export function IntroAnimController({ config, replayCounter, introActiveRef }) {
  const { camera, controls } = useThree();
  const anim = useRef({
    active: false,
    delayRemaining: 0,
    elapsed: 0,
    startPos: null,
    endPos: null,
    durationSec: 2.0,
    easing: null,
  });
  // Saved OrbitControls zoom/tilt limits, relaxed for the animation's
  // duration (see restoreControlsLimits below for why).
  const savedLimitsRef = useRef(null);

  // drei's <OrbitControls> runs its own controls.update() every frame
  // (unconditionally, whenever controls.enabled), and three.js's
  // OrbitControls.update() re-derives spherical coordinates from whatever
  // camera.position currently is and unconditionally clamps radius to
  // [minDistance, maxDistance] and polar angle to [minPolarAngle,
  // maxPolarAngle] — even with zero pending user input. This animation's
  // straight-line cartesian lerp between startPos/endPos routinely passes
  // outside those bounds (e.g. the "rise" preset starts below the target
  // and looks up, easily exceeding maxPolarAngle; close presets like
  // zoom_burst can dip under minDistance), so every frame OrbitControls
  // silently snaps the position back while this controller sets its own
  // intended position — the fight between the two is exactly what reads as
  // jitter. Relaxing the limits for the animation's duration removes the
  // fight; restoring them afterward keeps normal orbit/zoom behavior intact.
  // Mutates the imperative three.js OrbitControls instance directly, same as
  // the codebase's existing camera.fov / controls.target.copy() imperative
  // writes elsewhere — not a React-tracked value, so the assignments below
  // are intentional, not a stray render-time mutation.
  /* eslint-disable react-hooks/immutability */
  function relaxControlsLimits() {
    if (!controls || savedLimitsRef.current) return;
    savedLimitsRef.current = {
      minDistance: controls.minDistance,
      maxDistance: controls.maxDistance,
      minPolarAngle: controls.minPolarAngle,
      maxPolarAngle: controls.maxPolarAngle,
    };
    controls.minDistance = 0;
    controls.maxDistance = Infinity;
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = Math.PI;
  }

  function restoreControlsLimits() {
    const saved = savedLimitsRef.current;
    if (!controls || !saved) return;
    controls.minDistance = saved.minDistance;
    controls.maxDistance = saved.maxDistance;
    controls.minPolarAngle = saved.minPolarAngle;
    controls.maxPolarAngle = saved.maxPolarAngle;
    savedLimitsRef.current = null;
  }
  /* eslint-enable react-hooks/immutability */

  // Trigger animation when replayCounter increments
  // eslint-disable-next-line react-hooks/immutability -- relaxControlsLimits imperatively mutates the non-React-tracked OrbitControls instance, same pattern as camera.position writes below
  useEffect(() => {
    if (!config?.enabled || !config?.presetId) return;
    if (!controls || !camera) return;
    const resolved = resolveIntroConfig(config);
    if (!resolved.enabled) return;

    const endPos   = camera.position.clone();
    const target   = controls.target.clone();
    const startPos = resolved.getStartPos(endPos, target, resolved);

    relaxControlsLimits();

    // Snap camera to start position immediately — no interpolation
    camera.position.copy(startPos);

    anim.current = {
      active: true,
      delayRemaining: resolved.delayMs / 1000,
      elapsed: 0,
      startPos,
      endPos,
      durationSec: resolved.durationMs / 1000,
      easing: resolved.easing,
    };
    introActiveRef.current = true;
  }, [replayCounter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stop animation on user interaction (drag, touch)
  // eslint-disable-next-line react-hooks/immutability -- restoreControlsLimits imperatively mutates the non-React-tracked OrbitControls instance, same pattern as camera.fov writes elsewhere
  useEffect(() => {
    if (!controls) return;
    function onStart() {
      if (anim.current.active) {
        anim.current.active = false;
        introActiveRef.current = false;
        restoreControlsLimits();
      }
    }
    controls.addEventListener("start", onStart);
    return () => controls.removeEventListener("start", onStart);
    // restoreControlsLimits intentionally omitted: it's a fresh closure every
    // render, and re-subscribing this listener on every render is unnecessary.
  }, [controls, introActiveRef]); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore limits if the canvas/component unmounts mid-animation (e.g.
  // navigating away), so a relaxed limit never leaks onto a fresh mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally mount/unmount-only cleanup, not re-run on every render
  useEffect(() => restoreControlsLimits, []);

  // Animate each frame — runs at default priority 0, before SmoothZoomController (priority 1)
  // eslint-disable-next-line react-hooks/immutability -- restoreControlsLimits imperatively mutates the non-React-tracked OrbitControls instance, same pattern as camera.position writes in this same loop
  useFrame((_, delta) => {
    const a = anim.current;
    if (!a.active) return;
    // introActiveRef can also be cleared from outside (e.g. SmoothZoomController's
    // wheel handler, which has no other way to interrupt this animation —
    // the "start" listener above only fires for OrbitControls drag/touch,
    // never for wheel zoom).
    if (!introActiveRef.current) {
      a.active = false;
      restoreControlsLimits();
      return;
    }

    if (a.delayRemaining > 0) {
      a.delayRemaining = Math.max(0, a.delayRemaining - delta);
      return;
    }

    a.elapsed += delta;
    const t    = Math.min(a.elapsed / a.durationSec, 1);
    const ease = a.easing(t);

    camera.position.lerpVectors(a.startPos, a.endPos, ease);

    if (t >= 1) {
      a.active = false;
      introActiveRef.current = false;
      restoreControlsLimits();
    }
  });

  return null;
}
