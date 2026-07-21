import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { sampleOrbitTrack } from "../camera-motion/cameraTrack";
import { resolveIntroConfig } from "./introPresets";

// Compatibility adapter for existing Product intro config. The track itself is
// constrained in orbit space, so OrbitControls never needs temporary relaxed
// limits and cannot snap a Cartesian animation back every frame.
export function IntroAnimController({ config, replayCounter, introActiveRef }) {
  const { camera, controls } = useThree();
  const anim = useRef({ active: false });

  useEffect(() => {
    if (!config?.enabled || !config?.presetId || !controls || !camera) return;
    const resolved = resolveIntroConfig(config);
    if (!resolved.enabled) return;
    const endPos = camera.position.clone();
    const target = controls.target.clone();
    anim.current = {
      active: true,
      delayRemaining: resolved.delayMs / 1000,
      elapsed: 0,
      startPos: resolved.getStartPos(endPos, target, resolved),
      endPos,
      target,
      durationSec: Math.max(0.001, resolved.durationMs / 1000),
      easing: resolved.easing,
    };
    introActiveRef.current = true;
  }, [replayCounter]); // intro replay is intentionally imperative

  useEffect(() => {
    if (!controls) return undefined;
    const cancel = () => {
      if (!anim.current.active) return;
      anim.current.active = false;
      introActiveRef.current = false;
    };
    controls.addEventListener("start", cancel);
    return () => controls.removeEventListener("start", cancel);
  }, [controls, introActiveRef]);

  useFrame((_, delta) => {
    const current = anim.current;
    if (!current.active) return;
    if (!introActiveRef.current) {
      current.active = false;
      return;
    }
    if (current.delayRemaining > 0) {
      current.delayRemaining = Math.max(0, current.delayRemaining - delta);
      return;
    }
    current.elapsed += delta;
    const eased = current.easing(Math.min(current.elapsed / current.durationSec, 1));
    const pose = sampleOrbitTrack({
      startPosition: current.startPos.toArray(),
      endPosition: current.endPos.toArray(),
      startTarget: current.target.toArray(),
      endTarget: current.target.toArray(),
      t: eased,
      limits: controls,
    });
    camera.position.fromArray(pose.position);
    if (current.elapsed >= current.durationSec) {
      current.active = false;
      introActiveRef.current = false;
      controls.update();
    }
  });

  return null;
}
