import { Suspense, useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { ContactShadows, Environment } from "@react-three/drei";
import { CanvasTexture } from "three";
import { ProductViewerModel } from "./ProductViewerModel";
import { ViewerHotspots } from "./ViewerHotspots";

function ShowcaseBackground() {
  const { scene } = useThree();
  useEffect(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, "#383844");
    gradient.addColorStop(1, "#13131a");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1, 256);
    const texture = new CanvasTexture(canvas);
    /* eslint-disable-next-line react-hooks/immutability */
    scene.background = texture;
    return () => {
      texture.dispose();
      scene.background = null;
    };
  }, [scene]);
  return null;
}

export function ProductViewerScene({
  activeColor,
  activeHotspotId,
  activeMaterial,
  config,
  environmentConfig,
  floorConfig,
  hotspotsVisible,
  lightingConfig,
  modelUrl,
  onHotspotClick,
  onModelError,
  onModelReady,
  selectedMaterialTargetName,
  viewMode,
}) {
  const floor = floorConfig ?? {};
  const lighting = lightingConfig ?? {};
  const envId = environmentConfig?.id ?? null;
  const isShowcase = viewMode === "showcase";
  const ambientIntensity = lighting.ambientIntensity ?? 0.6;
  const dirIntensity = lighting.dirIntensity ?? 1.0;
  const shadowEnabled = lighting.shadowEnabled !== false;
  const showFloor = !isShowcase && floor.visible !== false;
  const showGrid = !isShowcase && floor.showGrid !== false;

  return (
    <>
      <color attach="background" args={["#080a0f"]} />
      <ambientLight intensity={ambientIntensity} />
      <directionalLight
        castShadow={shadowEnabled}
        intensity={dirIntensity}
        position={[5, 8, 5]}
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight intensity={dirIntensity * 0.3} position={[-3, 4, -3]} />

      <Suspense fallback={null}>
        {isShowcase && envId && <Environment background preset={envId} />}
        {isShowcase && !envId && <ShowcaseBackground />}
        {!isShowcase && envId && <Environment background={false} preset={envId} />}
      </Suspense>

      {showGrid && (
        <gridHelper args={[20, 40, "#2d3748", "#1e2533"]} position={[0, 0.001, 0]} />
      )}

      {showFloor && (
        <mesh position={[0, 0, 0]} receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[40, 40]} />
          <meshStandardMaterial
            color={floor.color ?? "#0f1117"}
            metalness={0}
            polygonOffset
            polygonOffsetFactor={1}
            polygonOffsetUnits={1}
            roughness={0.9}
          />
        </mesh>
      )}

      {shadowEnabled && !isShowcase && (
        <ContactShadows blur={2} far={4} opacity={0.4} position={[0, 0, 0]} scale={6} />
      )}

      <ProductViewerModel
        activeColor={activeColor}
        activeMaterial={activeMaterial}
        onModelError={onModelError}
        onModelReady={onModelReady}
        selectedMaterialTargetName={selectedMaterialTargetName}
        url={modelUrl}
      />

      <ViewerHotspots
        activeHotspotId={activeHotspotId}
        hotspots={config?.hotspots ?? []}
        onHotspotClick={onHotspotClick}
        visible={hotspotsVisible}
      />
    </>
  );
}
