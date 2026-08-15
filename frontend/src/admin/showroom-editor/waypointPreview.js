import { clampPitchDeg } from "../../showroom-v2/waypointNavigation.js";

const LOOK_SENSITIVITY_DEG_PER_PX = 0.2;

export function createWaypointPreviewPose(waypoint, eyeHeight) {
  const position = waypoint?.position ?? [0, 0, 0];
  return {
    position: [position[0], position[1] + eyeHeight, position[2]],
    yaw: Number(waypoint?.facingYaw ?? 0),
    pitch: clampPitchDeg(Number(waypoint?.facingPitch ?? 0)),
  };
}

export function rotateWaypointPreviewPose(pose, deltaX, deltaY) {
  return {
    ...pose,
    yaw: pose.yaw + deltaX * LOOK_SENSITIVITY_DEG_PER_PX,
    pitch: clampPitchDeg(pose.pitch - deltaY * LOOK_SENSITIVITY_DEG_PER_PX),
  };
}
