import { Canvas } from "@react-three/fiber";
import { Experience } from "./Experience";
import { OrbitControls } from "@react-three/drei";

export function Scene() {
  return (
    <Canvas
      camera={{
        position: [0, 1.6, 5],
        fov: 60,
      }}
    >
      <Experience />
    </Canvas>
  );
}