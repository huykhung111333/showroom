import { useLayoutEffect, useMemo } from "react";
import { Object3D } from "three";

// Key (shadow-casting) directional light for the single-product contexts:
// the Product Visual Editor and the public Product 3D Viewer. Both render a
// model normalized to ~2 units (scale = 2/largest, centered at origin, base at
// y=0), so the shadow camera frustum is fit tightly around that ~2×2×2 box.
//
// Without an explicit frustum, three.js defaults a DirectionalLight's shadow
// camera to ±5 (a 10×10 area). The normalized model then occupies only ~20% of
// it, wasting ~80% of the shadow-map resolution and producing heavy shadow acne
// (self-shadowing banding) on curved/grazing surfaces. Concentrating the same
// map on the model is a resolution win at zero extra draw cost.
//
// The frustum is set via an attached <orthographicCamera args={...}>, not
// individual `shadow-camera-*` props: constructing the camera with the bounds
// guarantees its projection matrix is computed correctly (piercing props on the
// pre-built default camera don't reliably trigger updateProjectionMatrix).
export function ProductKeyLight({
  color = "#ffffff",
  intensity = 1,
  castShadow = true,
  position = [5, 8, 5],
  shadowBlurSamples = 8,
  shadowIntensity = 1,
  shadowMapSize = 2048,
  target = [0, 1, 0],
}) {
  const targetObject = useMemo(() => new Object3D(), []);
  useLayoutEffect(() => {
    targetObject.position.set(target[0] ?? 0, target[1] ?? 1, target[2] ?? 0);
    targetObject.updateMatrixWorld();
  }, [target, targetObject]);

  return (
    <>
      <primitive object={targetObject} />
      <directionalLight
        color={color}
        position={position}
        intensity={intensity}
        target={targetObject}
        castShadow={castShadow}
        shadow-intensity={shadowIntensity}
        shadow-blurSamples={shadowBlurSamples}
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-bias={-0.00005}
        shadow-normalBias={0.02}
      >
        {/* left, right, top, bottom, near, far — fit to the normalized ~2×2×2
            model (space-diagonal radius ~1.73) viewed from ~10.7 units away. */}
        <orthographicCamera attach="shadow-camera" args={[-2.5, 2.5, 2.5, -2.5, 5, 20]} />
      </directionalLight>
    </>
  );
}
