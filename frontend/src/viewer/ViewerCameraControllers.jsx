import { useEffect } from "react";
import { useThree } from "@react-three/fiber";

// FOV is projection state rather than orbit pose, so it remains a separate
// adapter and never competes with CameraMotionController for position/target.
export function CameraFovController({ fov }) {
  const { camera } = useThree();
  useEffect(() => {
    const target = typeof fov === "number" && fov > 0 ? fov : 45;
    if (camera.fov === target) return;
    /* eslint-disable-next-line react-hooks/immutability */
    camera.fov = target;
    camera.updateProjectionMatrix();
  }, [camera, fov]);
  return null;
}
