import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { Vector3 } from "three";

const STREAMING_UPDATE_INTERVAL_MS = 250;
const POSITION_EPSILON = 1;
const DIRECTION_EPSILON = 0.04;

export function ViewerStreamingBridge({ active, onViewChange }) {
  const { camera } = useThree();
  const last = useRef({ at: Number.NEGATIVE_INFINITY, direction: new Vector3(), position: new Vector3() });
  const direction = useRef(new Vector3());

  useFrame((state) => {
    if (!active) return;
    const now = state.clock.elapsedTime * 1000;
    if (now - last.current.at < STREAMING_UPDATE_INTERVAL_MS) return;
    camera.getWorldDirection(direction.current);
    const moved = camera.position.distanceToSquared(last.current.position) >= POSITION_EPSILON ** 2;
    const turned = direction.current.dot(last.current.direction) < 1 - DIRECTION_EPSILON;
    if (last.current.at !== Number.NEGATIVE_INFINITY && !moved && !turned) return;
    last.current = { at: now, position: camera.position.clone(), direction: direction.current.clone() };
    onViewChange?.({
      position: [camera.position.x, camera.position.y, camera.position.z],
      direction: [direction.current.x, direction.current.y, direction.current.z],
    });
  });
  return null;
}
