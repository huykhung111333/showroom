import { Environment, Lightformer } from "@react-three/drei";

// Neutral studio image-based lighting used when the operator has NOT selected an
// HDR. Under only ambient + directional light, PBR materials read flat/plastic
// because there's no environment for them to reflect. This adds soft studio
// reflections for a more realistic look.
//
// It is built procedurally from <Lightformer>s rendered into a small 256²
// cubemap ONCE — deliberately NOT a drei CDN preset — so the common "no HDR"
// case gains no network dependency, stays offline-safe, and costs ~nothing per
// frame. `background` is left at its default (false): this only lights the
// scene, it never changes the visible background the operator chose.
export function DefaultStudioEnvironment({ intensity = 0.35 }) {
  return (
    <Environment resolution={256} environmentIntensity={intensity}>
      {/* Key soft-box, high and in front */}
      <Lightformer form="rect" intensity={2} scale={[6, 4, 1]} position={[0, 4, 3]} rotation={[-Math.PI / 6, 0, 0]} />
      {/* Fill from the left */}
      <Lightformer form="rect" intensity={1} scale={[4, 4, 1]} position={[-4, 2, 1]} rotation={[0, Math.PI / 4, 0]} />
      {/* Rim / separation from the back-right */}
      <Lightformer form="rect" intensity={1} scale={[4, 4, 1]} position={[4, 2, -2]} rotation={[0, -Math.PI / 3, 0]} />
      {/* Subtle ground bounce so undersides aren't dead black */}
      <Lightformer form="rect" intensity={0.4} scale={[10, 10, 1]} position={[0, -3, 0]} rotation={[Math.PI / 2, 0, 0]} />
    </Environment>
  );
}
