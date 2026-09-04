import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import { useGLTF } from "@react-three/drei";
import { Box3, Vector3 } from "three";
import { enableModelShadows } from "../canvas/modelShadows";
import { transformProductFrame } from "../canvas/productExperienceTransform";
import { useProductExperienceGrounding } from "../canvas/useProductExperienceGrounding";
import {
  applyMaterialTargetHighlight,
  applyVariantOverrides,
  disposeVariantMaterials,
  prepareVariantMaterials,
} from "../canvas/variantMaterials";

export function ProductViewerModel({
  activeColor,
  activeMaterial,
  onModelError,
  onModelReady,
  onSurfaceClick,
  retryToken = 0,
  selectedMaterialTargetName,
  productTransform,
  roomCollisionRoot,
  timedOut = false,
  url,
}) {
  if (!url || timedOut) {
    return <ModelFallback onModelReady={onModelReady} />;
  }

  return (
    <ModelErrorBoundary key={`${url}:${retryToken}`} onError={onModelError} url={url}>
      <Suspense fallback={<ModelFallback />}>
        <LoadedProductModel
          activeColor={activeColor}
          activeMaterial={activeMaterial}
          onModelReady={onModelReady}
          onSurfaceClick={onSurfaceClick}
          selectedMaterialTargetName={selectedMaterialTargetName}
          productTransform={productTransform}
          roomCollisionRoot={roomCollisionRoot}
          url={url}
        />
      </Suspense>
    </ModelErrorBoundary>
  );
}

function LoadedProductModel({
  activeColor,
  activeMaterial,
  onModelReady,
  onSurfaceClick,
  selectedMaterialTargetName,
  productTransform,
  roomCollisionRoot,
  url,
}) {
  const { scene } = useGLTF(url);
  const cloned = useMemo(() => {
    const next = scene.clone(true);
    prepareVariantMaterials(next);
    enableModelShadows(next);
    return next;
  }, [scene]);

  // Free this clone's variant materials when the model is swapped or the viewer
  // unmounts. Shared GLTF geometry/textures are left intact (see
  // disposeVariantMaterials) so the drei cache stays reusable.
  useEffect(() => () => disposeVariantMaterials(cloned), [cloned]);

  useEffect(() => {
    applyVariantOverrides(cloned, { color: activeColor, material: activeMaterial });
    applyMaterialTargetHighlight(cloned, selectedMaterialTargetName);
  }, [activeColor, activeMaterial, cloned, selectedMaterialTargetName]);

  const { frame, scale, offset } = useMemo(() => {
    const box = new Box3().setFromObject(cloned);
    const size = new Vector3();
    const center = new Vector3();
    box.getSize(size);
    box.getCenter(center);
    const largest = Math.max(size.x, size.y, size.z, 0.001);
    const modelScale = 2 / largest;
    const scaledSize = [size.x * modelScale, size.y * modelScale, size.z * modelScale];
    return {
      frame: {
        center: [0, scaledSize[1] / 2, 0],
        size: scaledSize,
      },
      scale: modelScale,
      offset: [-center.x * modelScale, -box.min.y * modelScale, -center.z * modelScale],
    };
  }, [cloned]);

  const productGroupRef = useRef(null);
  const { position, transform } = useProductExperienceGrounding({
    productGroupRef,
    productTransform,
    roomRoot: roomCollisionRoot,
  });
  const renderedTransform = useMemo(() => ({ ...transform, position }), [position, transform]);

  useEffect(() => {
    onModelReady?.({ frame: transformProductFrame(frame, renderedTransform), url });
  }, [frame, onModelReady, renderedTransform, url]);

  return (
    <group
      ref={productGroupRef}
      position={position}
      rotation={transform.rotation}
      scale={transform.scale}
    >
      <group position={offset} scale={[scale, scale, scale]} onClick={onSurfaceClick}>
        <primitive object={cloned} />
      </group>
    </group>
  );
}

function ModelFallback({ onModelReady }) {
  useEffect(() => {
    onModelReady?.(null);
  }, [onModelReady]);

  return (
    <mesh castShadow receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#334155" wireframe />
    </mesh>
  );
}

class ModelErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.url !== this.props.url) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error) {
    useGLTF.clear?.(this.props.url);
    this.props.onError?.(error);
  }

  render() {
    if (this.state.error) return <ModelFallback />;
    return this.props.children;
  }
}
