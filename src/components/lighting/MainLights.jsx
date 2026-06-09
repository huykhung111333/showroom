export function MainLights() {
  return (
    <>
      <ambientLight intensity={0.8} />

      <directionalLight
        position={[5, 8, 5]}
        intensity={2}
      />
    </>
  );
}