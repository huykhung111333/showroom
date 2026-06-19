import { Suspense, useEffect, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewport } from "@react-three/drei";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorScene } from "./EditorScene";
import { TourPreviewCamera } from "./TourPreviewCamera";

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
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const [modelLoadError, setModelLoadError] = useState(null);

  // draftConfig.modelUrl is set when a new asset is assigned in this session.
  // productMeta.modelUrl is the resolved URL from the initial load.
  const modelUrl = draftConfig.modelUrl ?? productMeta?.modelUrl ?? null;

  function handleModelError() {
    setModelLoadError(modelUrl);
  }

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
            dampingFactor={0.05}
            minPolarAngle={0}
            maxPolarAngle={Math.PI / 2}
          />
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
