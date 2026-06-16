import { Html, useGLTF } from "@react-three/drei";
import { Component, useEffect, useMemo, useRef } from "react";
import { Box3, Vector3 } from "three";
import { captureAssetLoadError } from "../../monitoring";
import { useShowroomStore } from "../../stores/showroomStore";

const TARGET_PRODUCT_SIZE = 2;

function ProductModel({ url }) {
  const { scene } = useGLTF(url);
  const pendingCleanupRef = useRef(new Map());
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const selectedColorId = useShowroomStore((state) => state.selectedColorId);
  const selectedMaterialId = useShowroomStore(
    (state) => state.selectedMaterialId
  );
  const config = useShowroomStore((state) => state.showroomConfig);
  const productScene = useMemo(() => cloneProductScene(scene), [scene]);
  const productMaterials = useMemo(
    () => collectProductMaterials(productScene),
    [productScene]
  );

  // Compute geometry metrics ONCE per product load, before productScene is
  // attached to the Three.js scene graph. Box3.setFromObject uses world-space
  // transforms, so recomputing after attachment would include the group's
  // position offset and corrupt the result on every mode switch.
  const { scale, cx, cy, cz, boxMinY } = useMemo(() => {
    const box = new Box3().setFromObject(productScene);
    const size = new Vector3();
    const center = new Vector3();
    box.getSize(size);
    box.getCenter(center);
    const largestSide = Math.max(size.x, size.y, size.z);
    const s = largestSide > 0 ? TARGET_PRODUCT_SIZE / largestSide : 1;
    return { scale: s, cx: center.x, cy: center.y, cz: center.z, boxMinY: box.min.y };
  }, [productScene]);

  // Recompute only the position when camera mode changes, using the cached
  // primitive values so no world-space bounding box is needed.
  const placement = useMemo(() => ({
    scale,
    position: cameraMode === "studio"
      ? [-cx * scale, -cy * scale, -cz * scale]
      : [-cx * scale, -boxMinY * scale, -cz * scale],
  }), [cameraMode, scale, cx, cy, cz, boxMinY]);

  useEffect(() => {
    applyProductVariants(
      productMaterials,
      config,
      selectedColorId,
      selectedMaterialId,
    );
  }, [config, productMaterials, selectedColorId, selectedMaterialId]);

  useEffect(() => {
    const pendingCleanups = pendingCleanupRef.current;
    const pendingCleanupId = pendingCleanups.get(productScene);

    if (pendingCleanupId) {
      window.clearTimeout(pendingCleanupId);
      pendingCleanups.delete(productScene);
    }

    return () => {
      const cleanupId = window.setTimeout(() => {
        pendingCleanups.delete(productScene);
        disposeOwnedProductResources(productScene);
      }, 0);

      pendingCleanups.set(productScene, cleanupId);
    };
  }, [productScene]);

  return (
    <group position={placement.position} scale={placement.scale}>
      <primitive object={productScene} />
    </group>
  );
}

function cloneProductScene(scene) {
  const productScene = scene.clone(true);

  productScene.traverse((object) => {
    if (!object.isMesh) {
      return;
    }

    object.castShadow = true;
    object.receiveShadow = true;
    // `scene.clone(true)` keeps geometry and textures shared with the cached
    // useGLTF asset. We only clone materials because variants mutate them per
    // product instance. That means cleanup must dispose only the cloned
    // materials we own, not the shared geometry/textures from the cache.
    object.material = cloneMaterials(object.material);
    storeOriginalMaterialValues(object.material);
  });

  return productScene;
}

function cloneMaterials(material) {
  if (Array.isArray(material)) {
    return material.map((item) => item.clone());
  }

  return material?.clone() ?? material;
}

function storeOriginalMaterialValues(material) {
  const materials = Array.isArray(material) ? material : [material];

  materials.forEach((item) => {
    if (!item) {
      return;
    }

    item.userData.productOriginal = {
      color: item.color?.clone() ?? null,
      roughness: item.roughness,
      metalness: item.metalness,
    };
  });
}

function collectProductMaterials(scene) {
  const materials = new Set();

  scene.traverse((object) => {
    if (!object.isMesh) {
      return;
    }

    const meshMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];

    meshMaterials.forEach((material) => {
      if (material) {
        materials.add(material);
      }
    });
  });

  return [...materials];
}

function applyProductVariants(materials, config, colorId, materialId) {
  const colorVariant = getVariant(config?.colors, colorId, config?.defaultColorId);
  const materialVariant = getVariant(
    config?.materials,
    materialId,
    config?.defaultMaterialId,
  );

  materials.forEach((material) => {
    const original = material.userData.productOriginal;

    if (colorVariant?.preserveOriginal && material.color && original?.color) {
      material.color.copy(original.color);
    } else if (colorVariant && material.color) {
      material.color.set(colorVariant.color);
    }

    if (materialVariant?.preserveOriginal && original) {
      material.roughness = original.roughness;
      material.metalness = original.metalness;
    } else if (materialVariant) {
      material.roughness = materialVariant.roughness;
      material.metalness = materialVariant.metalness;
    }
  });
}

function disposeOwnedProductResources(scene) {
  const materials = collectProductMaterials(scene);

  materials.forEach((material) => {
    delete material.userData.productOriginal;
    material.dispose();
  });
}

class ProductErrorBoundary extends Component {
  state = { hasError: false, retryToken: 0 };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    captureAssetLoadError(error, "gltf", {
      product_id: this.props.productId,
    });
  }

  handleRetry = () => {
    useGLTF.clear(this.props.url);
    this.setState((state) => ({
      hasError: false,
      retryToken: state.retryToken + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      return <ProductFallback onRetry={this.handleRetry} />;
    }

    return this.props.children(this.state.retryToken);
  }
}

function ProductFallback({ onRetry }) {
  return (
    <group position={[0, 0.55, 0]}>
      <Html center position={[0, 1.1, 0]}>
        <div className="model-error">
          <h2>Unable to load 3D model.</h2>
          <p>The showroom is still available. Try loading the product again.</p>
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      </Html>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[1.2, 1.1, 1.2]} />
        <meshStandardMaterial color="#8f8f8f" roughness={0.45} metalness={0.05} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.75, 0]}>
        <boxGeometry args={[0.7, 0.35, 0.7]} />
        <meshStandardMaterial color="#d9d9d9" roughness={0.35} metalness={0.1} />
      </mesh>
    </group>
  );
}

function getVariant(variants, selectedId, defaultId) {
  return (
    variants?.find((variant) => variant.id === selectedId) ??
    variants?.find((variant) => variant.id === defaultId) ??
    null
  );
}

export function Product() {
  const url = useShowroomStore((state) => state.showroomConfig?.modelUrl);
  const productId = useShowroomStore((state) => state.selectedProductId);

  if (!url) {
    return null;
  }

  return (
    <ProductErrorBoundary key={`${productId}:${url}`} url={url} productId={productId}>
      {(retryToken) => <ProductModel key={retryToken} url={url} />}
    </ProductErrorBoundary>
  );
}
