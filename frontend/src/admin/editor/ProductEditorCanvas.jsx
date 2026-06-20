import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewport } from "@react-three/drei";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorScene } from "./EditorScene";
import { TourPreviewCamera } from "./TourPreviewCamera";
import { IntroAnimController } from "../../canvas/IntroAnimController";

function toVectorArray(vector) {
  return [vector.x, vector.y, vector.z].map((value) => Number(value.toFixed(4)));
}

function CameraController({ fov }) {
  const { camera } = useThree();
  useEffect(() => {
    const target = typeof fov === "number" && fov > 0 ? fov : 45;
    if (camera.fov !== target) {
      /* eslint-disable-next-line react-hooks/immutability */
      camera.fov = target;
      camera.updateProjectionMatrix();
    }
  }, [fov, camera]);
  return null;
}

function CameraResetController() {
  const { controls } = useThree();
  const resetCounter = useProductEditorStore((s) => s._cameraResetCounter);

  useEffect(() => {
    if (!controls || resetCounter === 0) return;
    controls.reset();
  }, [resetCounter, controls]);

  return null;
}

// Fixed camera height above orbit target — matches initial camera.y=2 with target.y=0.
// phi = acos(H/r) naturally gives: far → near eye level, close → from above.
// This replicates the reference's fixed-height orbit behavior.
const TURNTABLE_H = 2.0;
const TURNTABLE_PHI_MIN = 35 * Math.PI / 180; // steepest: 35° from top (55° above horizon)
const TURNTABLE_PHI_MAX = 82 * Math.PI / 180; // flattest: 82° from top (8° above horizon)

function TurntableController() {
  const { camera, controls } = useThree();

  useEffect(() => {
    return () => {
      if (!controls) return;
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = Math.PI / 2;
    };
  }, [controls]);

  // Priority -1 so this runs before OrbitControls (priority 0),
  // meaning constraints are applied in the same frame they're computed.
  useFrame(() => {
    if (!controls) return;
    const r = camera.position.distanceTo(controls.target);
    const phi = r > TURNTABLE_H
      ? Math.acos(TURNTABLE_H / r)
      : TURNTABLE_PHI_MIN;
    const phiClamped = Math.max(TURNTABLE_PHI_MIN, Math.min(TURNTABLE_PHI_MAX, phi));
    /* eslint-disable-next-line react-hooks/immutability */
    controls.minPolarAngle = phiClamped;
    controls.maxPolarAngle = phiClamped;
  }, -1);

  return null;
}

// Replicates the reference demo's smooth zoom: targetR accumulates on wheel events,
// and the camera radius lerps toward it each frame (exponential decay, factor 0.08).
// OrbitControls applies zoom immediately — this replaces it with a smooth version.
const ZOOM_LERP = 0.08;
const ZOOM_SENSITIVITY = 0.0012; // radius changes ~12% per 100px deltaY

function SmoothZoomController({ introActiveRef }) {
  const { camera, controls, gl } = useThree();
  const targetR = useRef(null);

  useEffect(() => {
    function onWheel(e) {
      e.preventDefault();
      const r = camera.position.distanceTo(controls.target);
      if (targetR.current === null) targetR.current = r;
      // Clamp raw deltaY to avoid giant jumps on high-res touchpads
      const delta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100);
      const next = targetR.current * (1 + delta * ZOOM_SENSITIVITY);
      targetR.current = Math.max(controls.minDistance ?? 0.5, Math.min(controls.maxDistance ?? 50, next));
    }
    gl.domElement.addEventListener("wheel", onWheel, { passive: false });
    return () => gl.domElement.removeEventListener("wheel", onWheel);
  }, [camera, controls, gl]);

  // Priority 1: run after OrbitControls (priority 0) so rotation is already applied.
  // We then adjust only the radial component of camera position.
  useFrame(() => {
    if (introActiveRef?.current) return; // blocked while intro animation is playing
    if (!controls) return;
    const actualR = camera.position.distanceTo(controls.target);
    if (targetR.current === null) { targetR.current = actualR; return; }

    const lerpedR = actualR + (targetR.current - actualR) * ZOOM_LERP;
    if (Math.abs(lerpedR - actualR) < 0.0001) return;

    const dir = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, lerpedR);
  }, 1);

  return null;
}

function CameraStateTracker() {
  const { camera, controls } = useThree();
  const setCurrentCameraState = useProductEditorStore((s) => s.setCurrentCameraState);

  useEffect(() => {
    function syncCameraState() {
      setCurrentCameraState({
        position: toVectorArray(camera.position),
        target: controls?.target ? toVectorArray(controls.target) : [0, 0, 0],
      });
    }

    syncCameraState();
    controls?.addEventListener?.("change", syncCameraState);
    return () => controls?.removeEventListener?.("change", syncCameraState);
  }, [camera, controls, setCurrentCameraState]);

  return null;
}

export function ProductEditorCanvas() {
  const draftConfig    = useProductEditorStore((s) => s.draftConfig);
  const productMeta    = useProductEditorStore((s) => s.productMeta);
  const introConfig    = useProductEditorStore((s) => s.draftConfig.introConfig);
  const replayCounter  = useProductEditorStore((s) => s._introReplayCounter);
  const introActiveRef = useRef(false);
  const [modelLoadError, setModelLoadError] = useState(null);

  // draftConfig.modelUrl is set when a new asset is assigned in this session.
  // productMeta.modelUrl is the resolved URL from the initial load.
  const modelUrl = draftConfig.modelUrl ?? productMeta?.modelUrl ?? null;

  function handleModelError() {
    setModelLoadError(modelUrl);
  }

  const viewMode = draftConfig.viewMode ?? "orbit";
  const isTurntable = viewMode === "turntable";
  const isCinematic = viewMode === "cinematic" || viewMode === "fixed";

  const showNoModel = !modelUrl;
  const showLoadError = modelUrl && modelLoadError === modelUrl;

  return (
    <div className="pe-canvas-root">
      <Canvas
        camera={{ position: [0, 2, 5], fov: 45 }}
        shadows
        gl={{ antialias: true, alpha: false }}
        dpr={[1, 1.5]}
      >
        <Suspense fallback={null}>
          <CameraController fov={draftConfig.cameraConfig?.fov} />
          <EditorScene modelUrl={modelUrl} draftConfig={draftConfig} onModelError={handleModelError} />
          <TourPreviewCamera />
          <OrbitControls
            makeDefault
            minDistance={0.5}
            maxDistance={50}
            enableDamping
            dampingFactor={0.08}
            enableRotate={!isCinematic}
            enablePan={!isTurntable && !isCinematic}
            enableZoom={false}
          />
          <SmoothZoomController introActiveRef={introActiveRef} />
          {isTurntable && <TurntableController />}
          <IntroAnimController
            config={introConfig}
            replayCounter={replayCounter}
            introActiveRef={introActiveRef}
          />
          <CameraResetController />
          <CameraStateTracker />
          <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
            <GizmoViewport
              axisColors={["#f87171", "#4ade80", "#60a5fa"]}
              labelColor="white"
            />
          </GizmoHelper>
        </Suspense>
      </Canvas>
      {showNoModel && (
        <div className="pe-canvas-no-model">
          <p>No model assigned — select a 3D asset in the Assets tab</p>
        </div>
      )}
      {showLoadError && (
        <div className="pe-canvas-no-model">
          <p>Model file not found on storage — upload a new model in the Assets tab</p>
        </div>
      )}
    </div>
  );
}
