import { ContactShadows, Edges, Html, useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useMemo } from "react";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { getInfiniteStudioConfig, getRoomDimensions } from "./roomGeometry";

function Model({ onModelRef, url }) {
  const { scene } = useGLTF(url);
  const cloned = useMemo(() => clone(scene), [scene]);
  useEffect(() => {
    onModelRef?.(cloned);
    return () => onModelRef?.(null);
  }, [cloned, onModelRef]);
  return <primitive object={cloned} />;
}

function ModelFallback({ label, status = "Loading" }) {
  return (
    <group>
      <mesh>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#f59e0b" wireframe />
      </mesh>
      <Html center position={[0, 0.85, 0]} distanceFactor={8}>
        <div className="v2-asset-placeholder">
          <strong>{label || "Model"}</strong>
          <span>{status}</span>
        </div>
      </Html>
    </group>
  );
}

function BlankRoom({ roomConfig }) {
  const dims = getRoomDimensions(roomConfig);
  const floorColor = roomConfig?.floorColor ?? roomConfig?.floorConfig?.color ?? "#ffffff";
  const wallColor = roomConfig?.wallColor ?? "#f3f4f6";
  return (
    <group name="blank-room">
      <color attach="background" args={[wallColor]} />
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[dims.width, dims.depth]} />
        <meshStandardMaterial color={floorColor} roughness={0.9} />
      </mesh>
      <mesh receiveShadow position={[0, dims.height / 2, -dims.depth / 2]}>
        <boxGeometry args={[dims.width, dims.height, 0.25]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh receiveShadow position={[-dims.width / 2, dims.height / 2, 0]}>
        <boxGeometry args={[0.25, dims.height, dims.depth]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh receiveShadow position={[dims.width / 2, dims.height / 2, 0]}>
        <boxGeometry args={[0.25, dims.height, dims.depth]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <gridHelper args={[Math.max(dims.width, dims.depth), Math.max(dims.width, dims.depth), "#94a3b8", "#d1d5db"]} position={[0, 0.002, 0]} />
    </group>
  );
}

function InfiniteStudio({ roomConfig }) {
  const cfg = getInfiniteStudioConfig(roomConfig);
  const floorSize = cfg.workspaceRadius * 2;
  return (
    <group name="infinite-studio">
      <color attach="background" args={[roomConfig?.backgroundColor ?? "#f8fafc"]} />
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[floorSize, floorSize]} />
        <meshStandardMaterial color={roomConfig?.floorColor ?? "#ffffff"} roughness={0.95} />
      </mesh>
      <gridHelper args={[floorSize, Math.min(80, floorSize), "#94a3b8", "#d1d5db"]} position={[0, 0.002, 0]} />
      <ContactShadows position={[0, 0.001, 0]} opacity={0.3} scale={cfg.workspaceRadius} blur={2.5} far={8} />
    </group>
  );
}

function Placement({ placement, selected, hovered, mode, onClick, onPointerOver, onPointerOut, onObjectRef, onModelRef }) {
  if (placement.visible === false) return null;
  const canInteract = mode === "editor" || placement.isInteractive !== false;
  const position = vec3(placement.position, [0, 0, 0]);
  const rotation = vec3(placement.rotation, [0, 0, 0]);
  const scale = vec3(placement.scale, [1, 1, 1]);
  const label = placement.instanceLabel || placement.linkedProduct?.name || placement.asset?.key || "Placement";
  const url = placement.modelUrl || placement.asset?.publicUrl;
  const showLabel = mode !== "editor" && hovered;
  return (
    <group
      name={`placement-${placement.id}`}
      ref={(object) => onObjectRef?.(placement.id, object)}
      position={position}
      rotation={rotation}
      scale={scale}
      onClick={(event) => {
        if (!canInteract) return;
        event.stopPropagation();
        onClick?.(placement.id);
      }}
      onPointerOver={(event) => {
        if (!canInteract) return;
        event.stopPropagation();
        onPointerOver?.(placement.id);
      }}
      onPointerOut={(event) => {
        if (!canInteract) return;
        event.stopPropagation();
        onPointerOut?.(placement.id);
      }}
    >
      {selected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} userData={{ floorSnapHelper: true }}>
          <ringGeometry args={[0.7, 0.85, 48]} />
          <meshBasicMaterial color="#2563eb" transparent opacity={0.8} depthWrite={false} />
        </mesh>
      )}
      {hovered && (
        <mesh position={[0, 0.9, 0]} userData={{ floorSnapHelper: true }}>
          <boxGeometry args={[1.2, 1.8, 1.2]} />
          <meshBasicMaterial visible={false} />
          <Edges color="#2563eb" />
        </mesh>
      )}
      {showLabel && (
        <Html center position={[0, 1.8, 0]} distanceFactor={8}>
          <div className="v2-hover-label">{label}</div>
        </Html>
      )}
      {url ? (
        <Suspense fallback={<ModelFallback label={label} />}>
          <Model onModelRef={(object) => onModelRef?.(placement.id, object)} url={url} />
        </Suspense>
      ) : (
        <ModelFallback label={label} status="No model URL" />
      )}
    </group>
  );
}

export function ShowroomV2Scene({
  showroom,
  placements = [],
  mode = "viewer",
  selectedPlacementId = null,
  hoveredPlacementId = null,
  onPlacementClick,
  onPlacementHover,
  onPlacementObjectRef,
  onPlacementModelRef,
  children,
}) {
  const roomConfig = showroom?.roomConfig ?? {};
  const lighting = showroom?.lightingConfig ?? {};
  const spaceType = showroom?.spaceType ?? "INFINITE_STUDIO";
  return (
    <group name="showroom-v2-scene">
      <ambientLight intensity={lighting.ambientIntensity ?? 0.8} />
      <directionalLight
        castShadow
        position={[5, 10, 5]}
        intensity={lighting.dirIntensity ?? 1.2}
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight position={[-5, 6, -5]} intensity={0.35} />
      {spaceType === "INFINITE_STUDIO" ? <InfiniteStudio roomConfig={roomConfig} /> : <BlankRoom roomConfig={roomConfig} />}
      {placements.map((placement) => (
        <Placement
          key={placement.id}
          mode={mode}
          placement={placement}
          selected={placement.id === selectedPlacementId}
          hovered={placement.id === hoveredPlacementId}
          onClick={onPlacementClick}
          onPointerOver={onPlacementHover}
          onPointerOut={() => onPlacementHover?.(null)}
          onObjectRef={onPlacementObjectRef}
          onModelRef={onPlacementModelRef}
        />
      ))}
      {children}
    </group>
  );
}

function vec3(value, fallback) {
  return Array.isArray(value) && value.length === 3 ? value : fallback;
}
