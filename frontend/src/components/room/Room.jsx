import { useShowroomStore } from "../../stores/showroomStore";

export function Room() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);

  if (cameraMode === "studio") {
    return null;
  }

  return (
    <>
      {/* Floor */}
      <mesh receiveShadow rotation-x={-Math.PI / 2}>
        <planeGeometry args={[10, 10]} />
        <meshStandardMaterial color="#808080" />
      </mesh>
    </>
  );
}
