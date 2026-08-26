import { ProductKeyLight } from "./ProductKeyLight";
import { resolveProductLightingRuntime } from "./productLighting";

export function ProductLightingRig({ lightingConfig, qualityProfile, target = [0, 1, 0] }) {
  const lighting = resolveProductLightingRuntime(lightingConfig, target);
  const castShadow = lighting.shadowEnabled && qualityProfile?.shadowEnabled !== false;

  return (
    <>
      <ambientLight color={lighting.ambient.color} intensity={lighting.ambient.intensity} />
      <ProductKeyLight
        castShadow={castShadow}
        color={lighting.key.color}
        intensity={lighting.key.intensity}
        position={lighting.key.position}
        shadowBlurSamples={lighting.key.shadowBlurSamples}
        shadowIntensity={lighting.key.shadowIntensity}
        shadowMapSize={qualityProfile?.shadowMapSize}
        target={lighting.key.target}
      />
      <directionalLight color={lighting.fill.color} intensity={lighting.fill.intensity} position={lighting.fill.position} />
    </>
  );
}
