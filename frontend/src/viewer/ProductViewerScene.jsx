import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { CanvasTexture } from "three";
import { filterHotspotsByHiddenLayers } from "../canvas/hotspotLayers";
import { isHotspotVisible } from "../canvas/hotspotVisibility";
import {
  resolveHdrBackgroundBlurriness,
  shouldShowHdrBackground,
  shouldUseShowcaseFallbackBackground,
} from "./environmentDisplay";
import { ProductKeyLight } from "../canvas/ProductKeyLight";
import { ProductEnvironment } from "../canvas/ProductEnvironment";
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
  activeColorId,
  activeHotspotId,
  activeMaterial,
  activeMaterialId,
  activeTourStepId,
  config,
  environmentConfig,
  environmentRetryToken = 0,
  environmentTimedOut = false,
  floorConfig,
  hiddenLayers,
  hotspotsVisible,
  lightingConfig,
  modelRetryToken = 0,
  modelTimedOut = false,
  modelUrl,
  onHotspotClick,
  onHotspotPointerDown,
  onEnvironmentError,
  onEnvironmentReady,
  onModelError,
  onModelReady,
  qualityProfile,
  selectedMaterialTargetName,
  showHotspotNumbers,
  viewMode,
}) {
  const floor = floorConfig ?? {};
  const lighting = lightingConfig ?? {};
  const isShowcase = viewMode === "showcase";
  const showHdrBackground = shouldShowHdrBackground(environmentConfig, viewMode);
  const showFallbackBackground = shouldUseShowcaseFallbackBackground(environmentConfig, viewMode);
  const backgroundBlurriness = resolveHdrBackgroundBlurriness(environmentConfig);
  const ambientIntensity = lighting.ambientIntensity ?? 0.6;
  const dirIntensity = lighting.dirIntensity ?? 1.0;
  const shadowEnabled = lighting.shadowEnabled !== false;
  const showFloor = !isShowcase && floor.visible !== false;
  const showGrid = !isShowcase && floor.showGrid !== false;

  return (
    <>
      <color attach="background" args={["#080a0f"]} />
      <ambientLight intensity={ambientIntensity} />
      <ProductKeyLight castShadow={shadowEnabled && qualityProfile?.shadowEnabled !== false} intensity={dirIntensity} shadowMapSize={qualityProfile?.shadowMapSize} />
      <directionalLight intensity={dirIntensity * 0.3} position={[-3, 4, -3]} />

      <ProductEnvironment
        background={showHdrBackground}
        backgroundBlurriness={backgroundBlurriness}
        config={environmentConfig}
        onError={onEnvironmentError}
        onReady={onEnvironmentReady}
        resolution={qualityProfile?.environmentResolution}
        retryToken={environmentRetryToken}
        timedOut={environmentTimedOut}
      />
      {showFallbackBackground && <ShowcaseBackground />}

      {showGrid && (
        <gridHelper args={[20, 40, "#2d3748", "#1e2533"]} position={[0, 0.001, 0]} />
      )}

      {showFloor && (
        <mesh position={[0, 0, 0]} receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[20, 20]} />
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

      <ProductViewerModel
        activeColor={activeColor}
        activeMaterial={activeMaterial}
        onModelError={onModelError}
        onModelReady={onModelReady}
        retryToken={modelRetryToken}
        selectedMaterialTargetName={selectedMaterialTargetName}
        timedOut={modelTimedOut}
        url={modelUrl}
      />

      <ViewerHotspots
        activeHotspotId={activeHotspotId}
        frameInterval={qualityProfile?.hotspotFrameInterval}
        hotspots={filterHotspotsByHiddenLayers(config?.hotspots, hiddenLayers).filter((hotspot) =>
          isHotspotVisible(hotspot, { activeColorId, activeMaterialId, activeTourStepId }),
        )}
        onHotspotClick={onHotspotClick}
        onHotspotPointerDown={onHotspotPointerDown}
        showNumbers={showHotspotNumbers}
        visible={hotspotsVisible}
      />
    </>
  );
}
