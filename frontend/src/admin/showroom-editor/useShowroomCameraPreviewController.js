import { useCallback, useEffect } from "react";
import { yawPitchToDirection } from "../../showroom-v2/waypointNavigation";
import { roundTransform } from "../showroomEditorHelpers";
import { createWaypointPreviewPose } from "./waypointPreview";

/** Camera presets and waypoint preview are ephemeral editor behavior. */
export function useShowroomCameraPreviewController({
  cancelWaypointPreviewRef,
  config,
  eyeHeight,
  handleUpdateWaypoint,
  invalidateCanvas,
  navigation,
  orbitRef,
  setWaypointPreviewId,
  spawnPoint,
  waypointPreviewId,
  waypointPreviewPoseRef,
  waypointPreviewRestoreRef,
}) {
  const resetCameraView = useCallback(() => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    controls.target.set(0, 0, 0);
    controls.object.position.fromArray(config.startCamera?.position ?? [5, 4, 7]);
    controls.object.fov = config.startCamera?.fov ?? 50;
    controls.object.updateProjectionMatrix();
    controls.update();
    invalidateCanvas();
  }, [config.startCamera?.fov, config.startCamera?.position, invalidateCanvas, orbitRef]);

  const setCameraView = useCallback((view) => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    const distance = Math.max(8, (config.roomConfig?.visitorRadius ?? config.roomConfig?.width ?? 8) * 1.1);
    const positions = {
      front: [0, Math.max(2.5, distance * 0.35), distance],
      right: [distance, Math.max(2.5, distance * 0.35), 0],
      top: [0.001, distance, 0.001],
    };
    controls.target.set(0, 0, 0);
    controls.object.position.fromArray(positions[view] ?? positions.front);
    controls.object.lookAt(controls.target);
    controls.update();
    invalidateCanvas();
  }, [config.roomConfig?.visitorRadius, config.roomConfig?.width, invalidateCanvas, orbitRef]);

  const previewFromSpawn = useCallback(() => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    const position = [spawnPoint.position[0], spawnPoint.position[1] + eyeHeight, spawnPoint.position[2]];
    const target = [position[0] + spawnPoint.direction[0], position[1] + spawnPoint.direction[1], position[2] + spawnPoint.direction[2]];
    controls.object.position.fromArray(position);
    controls.target.fromArray(target);
    controls.update();
    invalidateCanvas();
  }, [eyeHeight, invalidateCanvas, orbitRef, spawnPoint]);

  const startWaypointPreview = useCallback((waypointId) => {
    if (!orbitRef.current) return;
    const waypoint = navigation.waypoints.find((item) => item.id === waypointId);
    if (!waypoint) return;
    const controls = orbitRef.current;
    waypointPreviewRestoreRef.current = { position: controls.object.position.toArray(), target: controls.target.toArray() };
    waypointPreviewPoseRef.current = createWaypointPreviewPose(waypoint, eyeHeight);
    const pose = waypointPreviewPoseRef.current;
    const direction = yawPitchToDirection(pose.yaw, pose.pitch);
    controls.object.position.fromArray(pose.position);
    controls.target.set(pose.position[0] + direction[0], pose.position[1] + direction[1], pose.position[2] + direction[2]);
    controls.update();
    setWaypointPreviewId(waypointId);
    invalidateCanvas();
  }, [eyeHeight, invalidateCanvas, navigation.waypoints, orbitRef, setWaypointPreviewId, waypointPreviewPoseRef, waypointPreviewRestoreRef]);

  const cancelWaypointPreview = useCallback((restoreCamera = true) => {
    const restore = waypointPreviewRestoreRef.current;
    if (restoreCamera && restore && orbitRef.current) {
      orbitRef.current.object.position.fromArray(restore.position);
      orbitRef.current.target.fromArray(restore.target);
      orbitRef.current.update();
      invalidateCanvas();
    }
    waypointPreviewPoseRef.current = null;
    waypointPreviewRestoreRef.current = null;
    setWaypointPreviewId(null);
  }, [invalidateCanvas, orbitRef, setWaypointPreviewId, waypointPreviewPoseRef, waypointPreviewRestoreRef]);

  const saveWaypointPreview = useCallback(() => {
    const pose = waypointPreviewPoseRef.current;
    if (!pose || !waypointPreviewId) return;
    if (orbitRef.current) {
      const direction = yawPitchToDirection(pose.yaw, pose.pitch);
      orbitRef.current.target.set(pose.position[0] + direction[0], pose.position[1] + direction[1], pose.position[2] + direction[2]);
      orbitRef.current.update();
    }
    handleUpdateWaypoint(waypointPreviewId, { facingYaw: roundTransform(pose.yaw), facingPitch: roundTransform(pose.pitch) });
    waypointPreviewPoseRef.current = null;
    waypointPreviewRestoreRef.current = null;
    setWaypointPreviewId(null);
  }, [handleUpdateWaypoint, orbitRef, setWaypointPreviewId, waypointPreviewId, waypointPreviewPoseRef, waypointPreviewRestoreRef]);

  useEffect(() => {
    cancelWaypointPreviewRef.current = cancelWaypointPreview;
  }, [cancelWaypointPreview, cancelWaypointPreviewRef]);

  return { cancelWaypointPreview, previewFromSpawn, resetCameraView, saveWaypointPreview, setCameraView, startWaypointPreview };
}
