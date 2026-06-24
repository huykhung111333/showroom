import { Component, Suspense, useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { useGLTF, Environment, ContactShadows } from "@react-three/drei";
import { Box3, CanvasTexture, Vector3 } from "three";
import { HotspotPlacer } from "./HotspotPlacer";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import {
  applyMaterialTargetHighlight,
  applyVariantOverrides,
  collectModelMaterialOptions,
  prepareVariantMaterials,
} from "../../canvas/variantMaterials";

function ShowcaseBackground() {
  const { scene } = useThree();
  useEffect(() => {
    const c = document.createElement("canvas");
    c.width = 1; c.height = 256;
    const ctx = c.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#383844");
    g.addColorStop(1, "#13131a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1, 256);
    const tex = new CanvasTexture(c);
    /* eslint-disable-next-line react-hooks/immutability */
    scene.background = tex;
    return () => {
      tex.dispose();
      scene.background = null;
    };
  }, [scene]);
  return null;
}

function ProductModel({ activeColor, activeMaterial, onMaterialOptions, selectedMaterialTargetName, url }) {
  const { scene } = useGLTF(url);
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const addHotspot = useProductEditorStore((s) => s.addHotspot);
  const cloned = useMemo(() => {
    const next = scene.clone(true);
    prepareVariantMaterials(next);
    return next;
  }, [scene]);

  useEffect(() => {
    onMaterialOptions?.(collectModelMaterialOptions(cloned));
  }, [cloned, onMaterialOptions]);

  useEffect(() => {
    applyVariantOverrides(cloned, { color: activeColor, material: activeMaterial });
    applyMaterialTargetHighlight(cloned, selectedMaterialTargetName);
  }, [cloned, activeColor, activeMaterial, selectedMaterialTargetName]);

  function handleSurfaceClick(event) {
    if (editorMode !== "hotspot" || placementMode !== "surface") return;
    event.stopPropagation();
    const point = event.point;
    if (!point) return;
    const normal = event.face?.normal?.clone?.();
    if (normal && event.object?.matrixWorld) normal.transformDirection(event.object.matrixWorld);
    const materials = Array.isArray(event.object?.material)
      ? event.object.material
      : [event.object?.material].filter(Boolean);
    const materialName = materials[0]?.name ?? null;
    addHotspot({
      x: point.x,
      y: point.y,
      z: point.z,
      normal: normal ? [normal.x, normal.y, normal.z] : [0, 1, 0],
      anchorMode: "surface",
      objectName: event.object?.name ?? null,
      materialName,
    });
  }

  const { scale, offset } = useMemo(() => {
    const box = new Box3().setFromObject(cloned);
    const size = new Vector3();
    const center = new Vector3();
    box.getSize(size);
    box.getCenter(center);
    const largest = Math.max(size.x, size.y, size.z, 0.001);
    const s = 2 / largest;
    return {
      scale: s,
      offset: [-center.x * s, -box.min.y * s, -center.z * s],
    };
  }, [cloned]);

  return (
    <group position={offset} scale={[scale, scale, scale]} onClick={handleSurfaceClick}>
      <primitive object={cloned} />
    </group>
  );
}

function ModelFallback() {
  return (
    <mesh>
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
    this.props.onError?.(error);
  }

  render() {
    if (this.state.error) return <ModelFallback />;
    return this.props.children;
  }
}

export function EditorScene({ activeColor, activeMaterial, modelUrl, draftConfig, selectedMaterialTargetName, viewMode, onMaterialOptions, onModelError }) {
  const floor = draftConfig?.floorConfig ?? {};
  const lighting = draftConfig?.lightingConfig ?? {};
  const envId = draftConfig?.environmentConfig?.id ?? null;

  const isShowcase = viewMode === "showcase";
  const ambientIntensity = lighting.ambientIntensity ?? 0.6;
  const dirIntensity = lighting.dirIntensity ?? 1.0;
  const shadowEnabled = lighting.shadowEnabled !== false;
  const showFloor = !isShowcase && floor.visible !== false;
  const showGrid  = !isShowcase && floor.showGrid !== false;

  return (
    <>
      {/* Ambient */}
      <ambientLight intensity={ambientIntensity} />

      {/* Key light */}
      <directionalLight
        position={[5, 8, 5]}
        intensity={dirIntensity}
        castShadow={shadowEnabled}
        shadow-mapSize={[1024, 1024]}
      />

      {/* Fill light */}
      <directionalLight position={[-3, 4, -3]} intensity={dirIntensity * 0.3} />

      {/* Environment */}
      {isShowcase && envId && <Environment preset={envId} background />}
      {isShowcase && !envId && <ShowcaseBackground />}
      {!isShowcase && envId && <Environment preset={envId} background={false} />}

      {/* Floor grid */}
      {showGrid && (
        <gridHelper args={[20, 40, "#2d3748", "#1e2533"]} position={[0, 0.001, 0]} />
      )}

      {/* Floor plane for shadows */}
      {showFloor && (
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
          <planeGeometry args={[40, 40]} />
          <meshStandardMaterial
            color={floor.color ?? "#0f1117"}
            roughness={0.9}
            metalness={0}
            polygonOffset
            polygonOffsetFactor={1}
            polygonOffsetUnits={1}
          />
        </mesh>
      )}

      {/* Contact shadows — not in showcase (no floor) */}
      {shadowEnabled && !isShowcase && (
        <ContactShadows
          position={[0, 0, 0]}
          opacity={0.4}
          scale={6}
          blur={2}
          far={4}
        />
      )}

      {/* Model */}
      {modelUrl && (
        <ModelErrorBoundary url={modelUrl} onError={onModelError}>
          <Suspense fallback={<ModelFallback />}>
            <ProductModel
              activeColor={activeColor}
              activeMaterial={activeMaterial}
              onMaterialOptions={onMaterialOptions}
              selectedMaterialTargetName={selectedMaterialTargetName}
              url={modelUrl}
            />
          </Suspense>
        </ModelErrorBoundary>
      )}

      {!modelUrl && <ModelFallback />}

      {/* Hotspot placer + markers (always rendered so markers show in all modes) */}
      <HotspotPlacer />
    </>
  );
}
