import { Component, Suspense, useMemo } from "react";
import { useGLTF, Grid, Environment, ContactShadows } from "@react-three/drei";
import { Box3, Vector3 } from "three";
import { HotspotPlacer } from "./HotspotPlacer";

function ProductModel({ url }) {
  const { scene } = useGLTF(url);
  const cloned = useMemo(() => scene.clone(true), [scene]);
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
    <group position={offset} scale={[scale, scale, scale]}>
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

export function EditorScene({ modelUrl, draftConfig, onModelError }) {
  const floor = draftConfig?.floorConfig ?? {};
  const lighting = draftConfig?.lightingConfig ?? {};
  const envId = draftConfig?.environmentConfig?.id ?? null;

  const ambientIntensity = lighting.ambientIntensity ?? 0.6;
  const dirIntensity = lighting.dirIntensity ?? 1.0;
  const shadowEnabled = lighting.shadowEnabled !== false;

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

      {/* Environment preset */}
      {envId && (
        <Environment preset={envId} background={false} />
      )}

      {/* Floor grid — only when showGrid is not explicitly false */}
      {floor.showGrid !== false && (
        <Grid
          args={[20, 20]}
          position={[0, 0.001, 0]}
          cellSize={0.5}
          cellThickness={0.3}
          cellColor="#1e2533"
          sectionSize={2}
          sectionThickness={0.6}
          sectionColor="#2d3748"
          fadeDistance={20}
          fadeStrength={1}
          followCamera={false}
          infiniteGrid
        />
      )}

      {/* Floor plane for shadows — polygonOffset pushes it back in depth to kill Z-fighting with the grid */}
      {floor.visible !== false && (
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

      {/* Contact shadows for grounding */}
      {shadowEnabled && (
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
            <ProductModel url={modelUrl} />
          </Suspense>
        </ModelErrorBoundary>
      )}

      {!modelUrl && <ModelFallback />}

      {/* Hotspot placer + markers (always rendered so markers show in all modes) */}
      <HotspotPlacer />
    </>
  );
}
