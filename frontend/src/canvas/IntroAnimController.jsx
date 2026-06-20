import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { INTRO_PRESETS } from "./introPresets";

export function IntroAnimController({ config, replayCounter, introActiveRef }) {
  const { camera, controls } = useThree();
  const anim = useRef({
    active: false,
    elapsed: 0,
    startPos: null,
    endPos: null,
    durationSec: 2.0,
    easing: null,
  });

  // Trigger animation when replayCounter increments
  useEffect(() => {
    if (!config?.enabled || !config?.presetId) return;
    if (!controls || !camera) return;
    const preset = INTRO_PRESETS[config.presetId];
    if (!preset) return;

    const endPos   = camera.position.clone();
    const target   = controls.target.clone();
    const startPos = preset.getStartPos(endPos, target);

    // Snap camera to start position immediately — no interpolation
    camera.position.copy(startPos);

    anim.current = {
      active: true,
      elapsed: 0,
      startPos,
      endPos,
      durationSec: preset.durationMs / 1000,
      easing: preset.easing,
    };
    introActiveRef.current = true;
  }, [replayCounter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stop animation on user interaction (drag, touch)
  useEffect(() => {
    if (!controls) return;
    function onStart() {
      if (anim.current.active) {
        anim.current.active = false;
        introActiveRef.current = false;
      }
    }
    controls.addEventListener("start", onStart);
    return () => controls.removeEventListener("start", onStart);
  }, [controls, introActiveRef]);

  // Animate each frame — runs at default priority 0, before SmoothZoomController (priority 1)
  useFrame((_, delta) => {
    const a = anim.current;
    if (!a.active) return;

    a.elapsed += delta;
    const t    = Math.min(a.elapsed / a.durationSec, 1);
    const ease = a.easing(t);

    camera.position.lerpVectors(a.startPos, a.endPos, ease);

    if (t >= 1) {
      a.active = false;
      introActiveRef.current = false;
    }
  });

  return null;
}
