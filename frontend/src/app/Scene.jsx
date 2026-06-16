import { Canvas } from "@react-three/fiber";
import { CAMERA_PRESETS } from "../config/cameraPresets";
import { Experience } from "./Experience";

export function Scene({ inModal = false, onCanvasReady }) {
  return (
    <Canvas
      shadows="percentage"
      onCreated={({ gl }) => {
        onCanvasReady?.(gl.domElement);
      }}
      style={{
        width: "100%",
        height: inModal ? "100%" : "100svh",
      }}
      gl={{
        antialias: true,
        preserveDrawingBuffer: true,
      }}
      camera={{
        position: CAMERA_PRESETS.orbit.position,
        fov: CAMERA_PRESETS.orbit.fov,
      }}
    >
      <Experience />
    </Canvas>
  );
}
