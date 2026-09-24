import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { CanvasTexture } from "three";
import { filterHotspotsByHiddenLayers } from "../canvas/hotspotLayers";
import { isHotspotVisible } from "../canvas/hotspotVisibility";
import {
  resolveHdrBackgroundBlurriness,
  resolveSolidBackgroundColor,
  shouldShowProductFloor,
  shouldShowProductGrid,
  shouldShowHdrBackground,
  shouldUseShowcaseFallbackBackground,
} from "./environmentDisplay";
import { ProductEnvironment } from "../canvas/ProductEnvironment";
import { ProductExperienceRoom } from "../canvas/ProductExperienceRoom";
import { ProductLightingRig } from "../canvas/ProductLightingRig";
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
  backgroundConfig,
  environmentConfig,
  environmentRetryToken = 0,
  environmentTimedOut = false,
  floorConfig,
  hiddenLayers,
  hotspotsVisible,
  lightingConfig,
  lightingTarget,
  modelRetryToken = 0,
  modelTimedOut = false,
  modelUrl,
  onHotspotClick,
  onHotspotPointerDown,
  onEnvironmentError,
  onEnvironmentReady,
  onModelError,
  onModelReady,
  onRoomCollisionRoot,
  roomCollisionRoot,
  qualityProfile,
  experienceConfig,
  onRoomError,
  onRoomReady,
  productTransform,
  roomRetryToken = 0,
  roomTimedOut = false,
  selectedMaterialTargetName,
  showHotspotNumbers,
  viewMode,
}) {
  const floor = floorConfig ?? {};
  const lighting = lightingConfig ?? {};
  const isExperience = viewMode === "experience";
  const showHdrBackground = !isExperience && shouldShowHdrBackground(environmentConfig, viewMode, backgroundConfig);
  const showFallbackBackground = !isExperience && shouldUseShowcaseFallbackBackground(environmentConfig, viewMode, backgroundConfig);
  const backgroundBlurriness = resolveHdrBackgroundBlurriness(environmentConfig);
  const showFloor = shouldShowProductFloor(floor, viewMode, backgroundConfig);
  const showGrid = shouldShowProductGrid(floor, viewMode, backgroundConfig);

  return (
    <>
      <color attach="background" args={[resolveSolidBackgroundColor(backgroundConfig, viewMode)]} />
      <ProductLightingRig lightingConfig={lighting} qualityProfile={qualityProfile} target={lightingTarget} />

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
      {isExperience && <ProductExperienceRoom
        onCollisionRoot={onRoomCollisionRoot}
        onError={onRoomError}
        onReady={onRoomReady}
        retryToken={roomRetryToken}
        timedOut={roomTimedOut}
        url={experienceConfig?.roomUrl}
      />}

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
        productTransform={productTransform}
        roomCollisionRoot={roomCollisionRoot}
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
