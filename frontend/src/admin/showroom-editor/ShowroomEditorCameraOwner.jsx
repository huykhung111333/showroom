import { OrbitControls } from "@react-three/drei";
import { ORBIT_MAX_POLAR_ANGLE } from "../../canvas/orbitConstants";
import { EditorCameraController, WaypointPreviewCameraController } from "./cameraControls";

/**
 * The single canvas boundary responsible for Showroom author-camera input.
 * Programmatic waypoint preview disables OrbitControls before it writes the
 * camera, while transform drags temporarily suspend ordinary orbit input.
 */
export function ShowroomEditorCameraOwner({
  activeTool,
  invalidateCanvas,
  modifierState,
  orbitRef,
  setModifierState,
  transformDragging,
  waypointPreviewId,
  waypointPreviewPoseRef,
}) {
  return (
    <>
      <OrbitControls
        ref={orbitRef}
        makeDefault
        maxPolarAngle={ORBIT_MAX_POLAR_ANGLE}
        onChange={invalidateCanvas}
        onEnd={() => setModifierState((current) => ({ ...current, dragging: false }))}
        onStart={() => setModifierState((current) => ({ ...current, dragging: true }))}
      />
      <EditorCameraController
        activeTool={activeTool}
        disabled={transformDragging || Boolean(waypointPreviewId)}
        modifierState={modifierState}
        onGestureChange={setModifierState}
        orbitRef={orbitRef}
      />
      <WaypointPreviewCameraController
        active={Boolean(waypointPreviewId)}
        onGestureChange={setModifierState}
        poseRef={waypointPreviewPoseRef}
      />
    </>
  );
}
