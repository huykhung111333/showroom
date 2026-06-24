import { useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Raycaster, Vector3 } from "three";

const BASE_SCALE = 0.62;
const ACTIVE_SCALE = 0.78;
const OCCLUSION_EPSILON = 0.015;

export function HotspotPin3D({ active = false, label = "Hotspot", onClick, position }) {
  const groupRef = useRef(null);
  const raycasterRef = useRef(new Raycaster());
  const targetPositionRef = useRef(new Vector3());
  const directionRef = useRef(new Vector3());
  const [hovered, setHovered] = useState(false);
  const { camera, scene } = useThree();
  const scale = active || hovered ? ACTIVE_SCALE : BASE_SCALE;

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    group.quaternion.copy(camera.quaternion);
  });

  return (
    <group
      ref={groupRef}
      position={position}
      scale={scale}
      onClick={(event) => {
        event.stopPropagation();
        if (isOccluded(groupRef.current, camera, scene, raycasterRef.current, targetPositionRef.current, directionRef.current)) return;
        onClick?.();
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = "";
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        if (isOccluded(groupRef.current, camera, scene, raycasterRef.current, targetPositionRef.current, directionRef.current)) return;
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      userData={{ label }}
    >
      <mesh renderOrder={8}>
        <ringGeometry args={[0.07, 0.095, 36]} />
        <meshBasicMaterial
          color={active || hovered ? "#ffffff" : "#7dd3fc"}
          depthTest
          depthWrite={false}
          opacity={0.82}
          transparent
        />
      </mesh>
      <mesh renderOrder={9}>
        <circleGeometry args={[0.04, 32]} />
        <meshBasicMaterial
          color={active || hovered ? "#38bdf8" : "#f8fafc"}
          depthTest
          depthWrite={false}
          opacity={0.96}
          transparent
        />
      </mesh>
      <mesh renderOrder={7}>
        <ringGeometry args={[0.115, 0.122, 36]} />
        <meshBasicMaterial
          color="#38bdf8"
          depthTest
          depthWrite={false}
          opacity={active || hovered ? 0.55 : 0.32}
          transparent
        />
      </mesh>
    </group>
  );
}

function isOccluded(root, camera, scene, raycaster, targetPosition, direction) {
  if (!root) return true;
  root.getWorldPosition(targetPosition);
  const distance = camera.position.distanceTo(targetPosition);
  direction.copy(targetPosition).sub(camera.position).normalize();
  raycaster.set(camera.position, direction);
  raycaster.far = distance - OCCLUSION_EPSILON;
  return raycaster
    .intersectObjects(scene.children, true)
    .some((hit) => !isOwnObject(hit.object, root));
}

function isOwnObject(object, root) {
  let current = object;
  while (current) {
    if (current === root) return true;
    current = current.parent;
  }
  return false;
}
