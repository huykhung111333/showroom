const disableRaycast = () => null;

function RoomSurface({ children, color, position, rotation, size }) {
  return (
    <mesh castShadow receiveShadow position={position} raycast={disableRaycast} rotation={rotation}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} metalness={0} roughness={0.82} />
      {children}
    </mesh>
  );
}

// A deliberately fixed presentation room. The rear wall is composed around an
// actual aperture, so its sill and muntins occlude the VSM key light instead
// of faking the window shadow with a texture.
export function ProductDaylightRoom() {
  return (
    <group name="product-daylight-room">
      <RoomSurface color="#d9d5cc" position={[0, -0.08, -0.2]} size={[6, 0.16, 5.6]} />
      <RoomSurface color="#dedbd3" position={[-3.05, 2.2, -0.2]} size={[0.1, 4.4, 5.6]} />
      <RoomSurface color="#dedbd3" position={[3.05, 2.2, -0.2]} size={[0.1, 4.4, 5.6]} />

      {/* Rear wall surrounding the 3.2 × 1.9 window opening at z = -2.7. */}
      <RoomSurface color="#e5e0d7" position={[0, 0.45, -2.7]} size={[6.1, 0.9, 0.16]} />
      <RoomSurface color="#e5e0d7" position={[0, 3.55, -2.7]} size={[6.1, 1.7, 0.16]} />
      <RoomSurface color="#e5e0d7" position={[-2.3, 1.85, -2.7]} size={[1.5, 1.7, 0.16]} />
      <RoomSurface color="#e5e0d7" position={[2.3, 1.85, -2.7]} size={[1.5, 1.7, 0.16]} />

      <RoomSurface color="#9a8267" position={[0, 0.92, -2.57]} size={[3.35, 0.12, 0.32]} />
      <RoomSurface color="#745e4a" position={[-1.62, 1.85, -2.55]} size={[0.12, 1.95, 0.22]} />
      <RoomSurface color="#745e4a" position={[1.62, 1.85, -2.55]} size={[0.12, 1.95, 0.22]} />
      <RoomSurface color="#745e4a" position={[0, 2.78, -2.55]} size={[3.35, 0.12, 0.22]} />
      <RoomSurface color="#745e4a" position={[0, 1.85, -2.55]} size={[0.1, 1.95, 0.22]} />
      <RoomSurface color="#745e4a" position={[0, 1.85, -2.55]} size={[3.35, 0.08, 0.22]} />

      {/* Static sky and garden sit behind the aperture. They are visual only. */}
      <mesh position={[0, 2.1, -3.15]} raycast={disableRaycast}>
        <planeGeometry args={[12, 6]} />
        <meshBasicMaterial color="#9ec9e7" />
      </mesh>
      <mesh position={[0, 0.95, -3.1]} raycast={disableRaycast}>
        <planeGeometry args={[12, 1.8]} />
        <meshBasicMaterial color="#6f9c5d" />
      </mesh>
      <mesh position={[-1.8, 1.28, -3.04]} raycast={disableRaycast}>
        <circleGeometry args={[0.75, 24]} />
        <meshBasicMaterial color="#426f43" />
      </mesh>
      <mesh position={[1.55, 1.16, -3.04]} raycast={disableRaycast}>
        <circleGeometry args={[0.58, 24]} />
        <meshBasicMaterial color="#4d7f48" />
      </mesh>
    </group>
  );
}
