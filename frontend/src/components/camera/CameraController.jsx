import { OrbitControls, PointerLockControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Euler, Vector3 } from "three";
import { CAMERA_PRESETS } from "../../config/cameraPresets";
import { useKeyboardMovement } from "../../hooks/useKeyboardMovement";
import { useShowroomStore } from "../../stores/showroomStore";
import { clampToRoomBounds } from "../../utils/roomBounds";

const MOVE_SPEED = 3;
const FOCUS_LERP_SPEED = 5;

export function CameraController() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);

  if (isIntroActive) {
    return <IntroCamera />;
  }

  if (isTourActive) {
    return <TourCamera />;
  }

  if (cameraMode === "walk") {
    return <WalkCamera />;
  }

  if (cameraMode === "studio") {
    return <StudioCamera />;
  }

  if (cameraMode === "focus") {
    return <FocusCamera />;
  }

  return <OrbitCamera />;
}

function OrbitCamera() {
  const { camera } = useThree();
  const isAutoRotate = useShowroomStore((state) => state.isAutoRotate);
  const initDoneRef = useRef(false);

  // Apply preset synchronously before OrbitControls reads camera position.
  // Using a ref guard so this only runs once per mount, not on every render.
  if (!initDoneRef.current) {
    initDoneRef.current = true;
    applyCameraPreset(camera, CAMERA_PRESETS.orbit);
  }

  return (
    <OrbitControls
      makeDefault
      target={CAMERA_PRESETS.orbit.target}
      enablePan={false}
      minDistance={2}
      maxDistance={8}
      maxPolarAngle={Math.PI / 2}
      autoRotate={isAutoRotate}
      autoRotateSpeed={0.7}
    />
  );
}

function StudioCamera() {
  const { camera } = useThree();
  const initDoneRef = useRef(false);

  if (!initDoneRef.current) {
    initDoneRef.current = true;
    applyCameraPreset(camera, CAMERA_PRESETS.studio);
  }

  return (
    <OrbitControls
      makeDefault
      target={CAMERA_PRESETS.studio.target}
      enablePan={false}
      minDistance={1.6}
      maxDistance={7}
      minPolarAngle={0.2}
      maxPolarAngle={Math.PI - 0.2}
      autoRotate={false}
    />
  );
}

function WalkCamera() {
  const { camera } = useThree();
  const movement = useKeyboardMovement();
  const vectors = useMemo(
    () => ({
      forward: new Vector3(),
      right: new Vector3(),
      move: new Vector3(),
      worldUp: new Vector3(0, 1, 0),
    }),
    []
  );
  const initDoneRef = useRef(false);

  if (!initDoneRef.current) {
    initDoneRef.current = true;
    applyCameraPreset(camera, CAMERA_PRESETS.walk);
  }

  useEffect(() => {
    return () => {
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
    };
  }, []);

  useFrame((_, delta) => {
    updateWalkingCamera(camera, movement, vectors, delta);
  });

  return <PointerLockControls makeDefault />;
}

function FocusCamera() {
  const clearHotspot = useShowroomStore((state) => state.clearHotspot);
  const hotspot = useShowroomStore((state) =>
    state.showroomConfig?.hotspots.find(
      (item) => item.id === state.focusedHotspot,
    ),
  );
  const targetPosition = useMemo(() => new Vector3(), []);
  const targetLookAt = useMemo(() => new Vector3(), []);

  useEffect(() => {
    if (!hotspot) {
      clearHotspot();
    }
  }, [clearHotspot, hotspot]);

  useFrame((state, delta) => {
    updateFocusCamera(
      state.camera,
      hotspot,
      targetPosition,
      targetLookAt,
      delta
    );
  });

  return null;
}

function IntroCamera() {
  const { camera } = useThree();
  const finishIntro = useShowroomStore((state) => state.finishIntro);
  const targetPosition = useMemo(() => new Vector3(), []);
  const targetLookAt = useMemo(() => new Vector3(), []);
  const initDoneRef = useRef(false);

  if (!initDoneRef.current) {
    initDoneRef.current = true;
    applyCameraPreset(camera, CAMERA_PRESETS.intro);
  }

  useFrame((state, delta) => {
    updateIntroCamera(
      state.camera,
      targetPosition,
      targetLookAt,
      delta,
      finishIntro
    );
  });

  return null;
}

function TourCamera() {
  const exitTour = useShowroomStore((state) => state.exitTour);
  const step = useShowroomStore(
    (state) => state.showroomConfig?.tourSteps[state.currentTourStepIndex],
  );
  const targetPosition = useMemo(() => new Vector3(), []);
  const targetLookAt = useMemo(() => new Vector3(), []);

  useEffect(() => {
    if (!step) {
      exitTour();
    }
  }, [exitTour, step]);

  useFrame((state, delta) => {
    updateTourCamera(
      state.camera,
      step,
      targetPosition,
      targetLookAt,
      delta
    );
  });

  return null;
}

function applyCameraPreset(camera, preset) {
  camera.position.set(...preset.position);
  camera.fov = preset.fov;

  if (preset.rotation) {
    camera.rotation.copy(new Euler(...preset.rotation));
  } else if (preset.target) {
    camera.lookAt(...preset.target);
  }

  camera.updateProjectionMatrix();
}

function updateIntroCamera(camera, targetPosition, targetLookAt, delta, onDone) {
  const preset = CAMERA_PRESETS.orbit;
  const duration = Math.max(CAMERA_PRESETS.intro.duration ?? 1.8, 0.1);
  const lerpAlpha = 1 - Math.exp((-4.6 * delta) / duration);

  targetPosition.fromArray(preset.position);
  targetLookAt.fromArray(preset.target);

  camera.position.lerp(targetPosition, lerpAlpha);
  camera.fov += (preset.fov - camera.fov) * lerpAlpha;
  camera.lookAt(targetLookAt);
  camera.updateProjectionMatrix();

  if (
    camera.position.distanceTo(targetPosition) < 0.025 &&
    Math.abs(camera.fov - preset.fov) < 0.1
  ) {
    camera.position.copy(targetPosition);
    camera.fov = preset.fov;
    camera.lookAt(targetLookAt);
    camera.updateProjectionMatrix();
    onDone();
  }
}

function updateTourCamera(camera, step, targetPosition, targetLookAt, delta) {
  if (!step) {
    return;
  }

  const duration = Math.max(step.duration ?? 1.2, 0.1);
  const lerpAlpha = 1 - Math.exp((-4.6 * delta) / duration);

  targetPosition.fromArray(step.cameraPosition);
  targetLookAt.fromArray(step.target);

  camera.position.lerp(targetPosition, lerpAlpha);
  camera.fov += (CAMERA_PRESETS.focus.fov - camera.fov) * lerpAlpha;
  camera.lookAt(targetLookAt);
  camera.updateProjectionMatrix();
}

function updateFocusCamera(camera, hotspot, targetPosition, targetLookAt, delta) {
  if (!hotspot) {
    return;
  }

  const preset = CAMERA_PRESETS.focus;
  const lerpAlpha = 1 - Math.exp(-FOCUS_LERP_SPEED * delta);

  targetPosition.fromArray(hotspot.cameraPosition ?? preset.position);
  targetLookAt.fromArray(hotspot.target ?? preset.target);

  camera.position.lerp(targetPosition, lerpAlpha);
  camera.fov += (preset.fov - camera.fov) * lerpAlpha;
  camera.lookAt(targetLookAt);
  camera.updateProjectionMatrix();
}

function updateWalkingCamera(camera, movement, vectors, delta) {
  vectors.forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
  vectors.forward.y = 0;
  vectors.forward.normalize();

  vectors.right.crossVectors(vectors.forward, vectors.worldUp).normalize();
  vectors.move.set(0, 0, 0);

  if (movement.forward) {
    vectors.move.add(vectors.forward);
  }

  if (movement.backward) {
    vectors.move.sub(vectors.forward);
  }

  if (movement.left) {
    vectors.move.sub(vectors.right);
  }

  if (movement.right) {
    vectors.move.add(vectors.right);
  }

  if (vectors.move.lengthSq() > 0) {
    vectors.move.normalize().multiplyScalar(MOVE_SPEED * delta);
    camera.position.add(vectors.move);
  }

  camera.position.y = CAMERA_PRESETS.walk.position[1];
  clampToRoomBounds(camera.position);
}
