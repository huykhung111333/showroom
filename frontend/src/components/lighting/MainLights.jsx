export function MainLights({ environment }) {
  return (
    <>
      <ambientLight intensity={environment.ambientIntensity} />

      <directionalLight
        castShadow
        position={environment.directionalPosition}
        intensity={environment.directionalIntensity}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={0.5}
        shadow-camera-far={20}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
      />
    </>
  );
}
