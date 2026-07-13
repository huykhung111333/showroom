import { Suspense, useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import { CanvasTexture } from "three";
import { filterHotspotsByHiddenLayers } from "../canvas/hotspotLayers";
import { isHotspotVisible } from "../canvas/hotspotVisibility";
import {
  resolveHdrBackgroundBlurriness,
  shouldShowHdrBackground,
  shouldUseShowcaseFallbackBackground,
} from "./environmentDisplay";
import { ProductKeyLight } from "../canvas/ProductKeyLight";
import { DefaultStudioEnvironment } from "../canvas/DefaultStudioEnvironment";
import { ProductViewerModel } from "./ProductViewerModel";
import { ViewerHotspots } from "./ViewerHotspots";
import { ENVIRONMENT_PRESETS } from "./viewerConfig";

// drei's <Environment preset> throws (uncaught, crashing the whole canvas) if
// given anything outside its built-in preset list. environmentConfig.id is a
// preset name for products — but a stray catalog-environment id or a typo must
// degrade to the default studio environment, never crash the viewer.
const VALID_ENV_PRESETS = new Set(
  ENVIRONMENT_PRESETS.map((preset) => preset.value).filter(Boolean),
);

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
  floorConfig,
  hiddenLayers,
  hotspotsVisible,
  lightingConfig,
  modelUrl,
  onHotspotClick,
  onModelError,
  onModelReady,
  selectedMaterialTargetName,
  showHotspotNumbers,
  viewMode,
}) {
  const floor = floorConfig ?? {};
  const lighting = lightingConfig ?? {};
  const rawEnvId = environmentConfig?.id ?? null;
  const envId = VALID_ENV_PRESETS.has(rawEnvId) ? rawEnvId : null;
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
      <ProductKeyLight castShadow={shadowEnabled} intensity={dirIntensity} />
      <directionalLight intensity={dirIntensity * 0.3} position={[-3, 4, -3]} />

      <Suspense fallback={null}>
        {envId ? (
          <Environment
            background={showHdrBackground}
            backgroundBlurriness={backgroundBlurriness}
            preset={envId}
          />
        ) : (
          <DefaultStudioEnvironment />
        )}
        {showFallbackBackground && <ShowcaseBackground />}
      </Suspense>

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
        selectedMaterialTargetName={selectedMaterialTargetName}
        url={modelUrl}
      />

      <ViewerHotspots
        activeHotspotId={activeHotspotId}
        hotspots={filterHotspotsByHiddenLayers(config?.hotspots, hiddenLayers).filter((hotspot) =>
          isHotspotVisible(hotspot, { activeColorId, activeMaterialId, activeTourStepId }),
        )}
        onHotspotClick={onHotspotClick}
        showNumbers={showHotspotNumbers}
        visible={hotspotsVisible}
      />
    </>
  );
}
