import { useCallback } from "react";
import { Vector3 } from "three";
import {
  clampSpawnToMovementBounds,
  normalizeSpawnDirection,
} from "../../showroom-v2/roomGeometry";
import { CANVAS_TOOLS } from "../../showroom-v2/editorInteraction";
import {
  addWaypoint,
  connectWaypoints,
  disconnectWaypoints,
  findReferencingWaypoints,
  removeWaypoint,
  setEntryWaypoint,
  setNavigationMode,
} from "../../showroom-v2/waypointNavigation";
import { roundTransform } from "../showroomEditorHelpers";

/** Keeps waypoint/spawn edits out of the page composition without persisting UI state. */
export function useShowroomNavigationController({
  activeCanvasTool,
  config,
  handleSelectWaypoint,
  handleUpdateWaypoint,
  invalidateCanvas,
  modifierState,
  navigation,
  selectedWaypointId,
  selectedWaypointObject,
  setCanvasTool,
  setPlacingWaypoint,
  setSelectedWaypointId,
  setSpawnObject,
  spawnPoint,
  spawnRef,
  t,
  updateRoomConfig,
  orbitRef,
}) {
  const armWaypointPlacement = useCallback(() => {
    setCanvasTool(CANVAS_TOOLS.SELECT);
    setPlacingWaypoint(true);
  }, [setCanvasTool, setPlacingWaypoint]);

  const cancelWaypointPlacement = useCallback(() => {
    setPlacingWaypoint(false);
  }, [setPlacingWaypoint]);

  const handlePlaceWaypointAt = useCallback((position) => {
    updateRoomConfig({
      navigation: addWaypoint(navigation, {
        position,
        facingYaw: 0,
        label: t("waypoints.defaultWaypointLabel", { count: navigation.waypoints.length + 1 }),
      }),
    }, "add_waypoint");
    setPlacingWaypoint(false);
  }, [navigation, setPlacingWaypoint, t, updateRoomConfig]);

  const setTransformFromWaypoint = useCallback(() => {
    if (!selectedWaypointObject || !selectedWaypointId) return;
    const { x, z } = selectedWaypointObject.position;
    handleUpdateWaypoint(selectedWaypointId, { position: [roundTransform(x), 0, roundTransform(z)] });
  }, [handleUpdateWaypoint, selectedWaypointId, selectedWaypointObject]);

  const handleSetNavigationMode = useCallback((mode) => {
    if (mode !== "free_roam") {
      spawnRef.current = null;
      setSpawnObject(null);
    } else {
      setSelectedWaypointId(null);
    }
    updateRoomConfig({ navigation: setNavigationMode(navigation, mode) }, "set_navigation_mode");
  }, [navigation, setSelectedWaypointId, setSpawnObject, spawnRef, updateRoomConfig]);

  const handleSetEntryWaypoint = useCallback((waypointId) => {
    updateRoomConfig({ navigation: setEntryWaypoint(navigation, waypointId) }, "set_entry_waypoint");
  }, [navigation, updateRoomConfig]);

  const handleConnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: connectWaypoints(navigation, fromId, toId, options) }, "connect_waypoints");
  }, [navigation, updateRoomConfig]);

  const handleDisconnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: disconnectWaypoints(navigation, fromId, toId, options) }, "disconnect_waypoints");
  }, [navigation, updateRoomConfig]);

  const handleWaypointMarkerClick = useCallback((waypointId, event) => {
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.dragging) return;
    if (event?.shiftKey && selectedWaypointId && selectedWaypointId !== waypointId && navigation.mode === "guided_waypoints") {
      const from = navigation.waypoints.find((waypoint) => waypoint.id === selectedWaypointId);
      if (from?.connectsTo.includes(waypointId)) handleDisconnectWaypoints(selectedWaypointId, waypointId);
      else handleConnectWaypoints(selectedWaypointId, waypointId);
      return;
    }
    handleSelectWaypoint(waypointId);
  }, [activeCanvasTool, handleConnectWaypoints, handleDisconnectWaypoints, handleSelectWaypoint, modifierState.dragging, navigation.mode, navigation.waypoints, selectedWaypointId]);

  const waypointReferences = useCallback((waypointId) => findReferencingWaypoints(navigation, waypointId), [navigation]);

  const handleRemoveWaypoint = useCallback((waypointId) => {
    if (selectedWaypointId === waypointId) setSelectedWaypointId(null);
    updateRoomConfig({ navigation: removeWaypoint(navigation, waypointId) }, "remove_waypoint");
  }, [navigation, selectedWaypointId, setSelectedWaypointId, updateRoomConfig]);

  const setSpawnFromCamera = useCallback(() => {
    if (!orbitRef.current) return;
    const camera = orbitRef.current.object;
    const direction = new Vector3();
    camera.getWorldDirection(direction);
    direction.y = 0;
    if (direction.lengthSq() < 0.0001) direction.set(0, 0, -1);
    direction.normalize();
    const nextSpawn = clampSpawnToMovementBounds({
      position: [roundTransform(camera.position.x), 0, roundTransform(camera.position.z)],
      direction: [roundTransform(direction.x), 0, roundTransform(direction.z)],
    }, config.spaceType, config.roomConfig, true);
    updateRoomConfig({ spawnPoint: nextSpawn }, "set_spawn_point");
    invalidateCanvas();
  }, [config.roomConfig, config.spaceType, invalidateCanvas, orbitRef, updateRoomConfig]);

  const handleSpawnPatch = useCallback((patch) => {
    const nextSpawn = clampSpawnToMovementBounds({
      ...spawnPoint,
      ...patch,
      direction: patch.direction ? normalizeSpawnDirection(patch.direction) : spawnPoint.direction,
    }, config.spaceType, config.roomConfig, true);
    updateRoomConfig({ spawnPoint: nextSpawn }, "update_spawn_point");
  }, [config.roomConfig, config.spaceType, spawnPoint, updateRoomConfig]);

  const handleEyeHeightChange = useCallback((eyeHeightValue) => {
    const next = Math.max(1, Math.min(2.2, Number(eyeHeightValue) || 1.7));
    updateRoomConfig({ eyeHeight: roundTransform(next) }, "update_eye_height");
  }, [updateRoomConfig]);

  return {
    armWaypointPlacement,
    cancelWaypointPlacement,
    handleConnectWaypoints,
    handleDisconnectWaypoints,
    handleEyeHeightChange,
    handlePlaceWaypointAt,
    handleRemoveWaypoint,
    handleSetEntryWaypoint,
    handleSetNavigationMode,
    handleSpawnPatch,
    handleWaypointMarkerClick,
    setSpawnFromCamera,
    setTransformFromWaypoint,
    waypointReferences,
  };
}
