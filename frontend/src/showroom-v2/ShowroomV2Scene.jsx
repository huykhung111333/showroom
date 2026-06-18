import { ContactShadows, Edges, Environment, Grid, Html, useGLTF } from "@react-three/drei";
import { Component, Suspense, useCallback, useMemo } from "react";
import { getEnvironmentById } from "../config/environmentConfig";
import { MainLights } from "../components/lighting/MainLights";
import { buildBlankRoomParts, getInfiniteStudioConfig, getRoomDimensions, normalizePlacementTransform } from "./roomGeometry";

// ─── Blank Room ───────────────────────────────────────────────────────────────

function BlankRoom({ roomConfig, isEditor = false, showBackground = true }) {
  const dims = useMemo(() => getRoomDimensions(roomConfig), [roomConfig]);
  const parts = useMemo(() => buildBlankRoomParts(dims), [dims]);

  return (
    <group name="blank-room">
      {/* Match sky color to wall color so the area above walls doesn't appear black */}
      {showBackground && (
        <color attach="background" args={[dims.wallColor ?? "#f0ede8"]} />
      )}
      {/* Floor */}
      <mesh
        receiveShadow={parts.floor.receiveShadow}
        position={parts.floor.position}
        rotation={parts.floor.rotation}
      >
        <planeGeometry args={parts.floor.args} />
        <meshStandardMaterial color={parts.floor.color} roughness={0.8} metalness={0} />
      </mesh>

      {/* Back wall */}
      <mesh receiveShadow position={parts.backWall.position}>
        <boxGeometry args={parts.backWall.args} />
        <meshStandardMaterial color={parts.backWall.color} roughness={0.9} />
      </mesh>

      {/* Front wall */}
      <mesh receiveShadow position={parts.frontWall.position}>
        <boxGeometry args={parts.frontWall.args} />
        <meshStandardMaterial color={parts.frontWall.color} roughness={0.9} />
      </mesh>

      {/* Left wall */}
      <mesh receiveShadow position={parts.leftWall.position}>
        <boxGeometry args={parts.leftWall.args} />
        <meshStandardMaterial color={parts.leftWall.color} roughness={0.9} />
      </mesh>

      {/* Right wall */}
      <mesh receiveShadow position={parts.rightWall.position}>
        <boxGeometry args={parts.rightWall.args} />
        <meshStandardMaterial color={parts.rightWall.color} roughness={0.9} />
      </mesh>

      {/* Subtle floor grid — viewer only; editor shows the EditorHelpers snap grid instead */}
      {!isEditor && (
        <Grid
          args={[dims.width, dims.depth]}
          position={[0, 0.001, 0]}
          cellSize={1}
          cellThickness={0.3}
          cellColor="#b0b0b0"
          sectionSize={5}
          sectionThickness={0.6}
          sectionColor="#888888"
          fadeDistance={18}
          fadeStrength={1}
          infiniteGrid={false}
        />
      )}
    </group>
  );
}

// ─── Infinite Studio ─────────────────────────────────────────────────────────

function InfiniteStudio({ roomConfig, showBackground = true }) {
  const cfg = useMemo(() => getInfiniteStudioConfig(roomConfig), [roomConfig]);
  const floorSize = cfg.workspaceRadius * 4;

  return (
    <group name="infinite-studio">
      {showBackground && (
        <>
          <color attach="background" args={[cfg.backgroundColor]} />
          <fog attach="fog" color={cfg.backgroundColor} near={cfg.fogDistance * 0.6} far={cfg.fogDistance} />
        </>
      )}

      {/* Large white floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[floorSize, floorSize]} />
        <meshStandardMaterial color={cfg.floorColor} roughness={0.95} />
      </mesh>

      {/* Soft contact shadows on the floor */}
      <ContactShadows
        position={[0, 0.001, 0]}
        opacity={0.35}
        scale={cfg.workspaceRadius * 2}
        blur={2.5}
        far={8}
        color="#000000"
      />
    </group>
  );
}

// ─── Room Template GLB ────────────────────────────────────────────────────────

function RoomTemplateModelInner({ url }) {
  const { scene } = useGLTF(url);
  return <primitive object={scene} />;
}

function RoomTemplateFallback() {
  return (
    <mesh>
      <boxGeometry args={[0.5, 0.5, 0.5]} />
      <meshStandardMaterial color="#cccccc" wireframe />
    </mesh>
  );
}

class RoomTemplateErrorBoundary extends Component {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  render() {
    if (this.state.hasError) return <RoomTemplateFallback />;
    return this.props.children;
  }
}

function RoomTemplateModel({ url }) {
  if (!url) return null;
  return (
    <RoomTemplateErrorBoundary>
      <Suspense fallback={<RoomTemplateFallback />}>
        <RoomTemplateModelInner url={url} />
      </Suspense>
    </RoomTemplateErrorBoundary>
  );
}

// ─── Spawn Marker (Editor-only) ───────────────────────────────────────────────

/**
 * Compute yaw (rotation around Y) from a direction vector [dx, dy, dz].
 * The marker's local -Z axis is the direction the visitor faces.
 * yaw = atan2(-dx, -dz)
 */
function yawFromDirection(dir) {
  const [dx, , dz] = dir;
  return Math.atan2(-dx, -dz);
}

export function SpawnMarker({ spawnPoint, isSelected, onClick, onObjectChange }) {
  const pos = spawnPoint?.position ?? [0, 0, 0];
  const dir = spawnPoint?.direction ?? [0, 0, -1];
  const yaw = yawFromDirection(dir);
  const color = isSelected ? "#3b82f6" : "#22c55e";
  const ringColor = isSelected ? "#93c5fd" : "#86efac";

  const groupRef = useCallback(
    (object) => onObjectChange?.("spawn", object),
    [onObjectChange],
  );

  return (
    <group
      name="spawn-marker"
      ref={groupRef}
      position={[pos[0], pos[1], pos[2]]}
      rotation={[0, yaw, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
    >
      {/* Ground ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <ringGeometry args={[0.35, 0.5, 32]} />
        <meshBasicMaterial color={ringColor} transparent opacity={0.8} depthWrite={false} />
      </mesh>

      {/* Vertical pole */}
      <mesh position={[0, 0.85, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 1.7, 8]} />
        <meshStandardMaterial color={color} />
      </mesh>

      {/* Arrowhead cone pointing in -Z (look direction) */}
      <mesh position={[0, 1.55, -0.3]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.15, 0.35, 8]} />
        <meshStandardMaterial color={color} />
      </mesh>

      {/* Eye-level disc */}
      <mesh position={[0, 1.7, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.22, 16]} />
        <meshBasicMaterial color={color} transparent opacity={0.7} depthWrite={false} />
      </mesh>
    </group>
  );
}

// ─── Placed Product ───────────────────────────────────────────────────────────

function PlacedProductModel({ url }) {
  const { scene } = useGLTF(url);
  // Clone so each placement gets its own scene graph; geometry/textures stay shared
  const cloned = useMemo(() => scene.clone(true), [scene]);
  return <primitive object={cloned} />;
}

function PlacedProductWireframe({ label = "Missing product asset", assetStatus = "NOT READY" }) {
  return (
    <group>
      <mesh>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#f59e0b" wireframe opacity={0.8} transparent />
      </mesh>
      <Html center position={[0, 0.8, 0]} distanceFactor={8} zIndexRange={[100, 0]}>
        <div className="v2-asset-placeholder">
          <strong>{label}</strong>
          <span>{assetStatus}</span>
        </div>
      </Html>
    </group>
  );
}

class PlacedProductErrorBoundary extends Component {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  render() {
    if (this.state.hasError) return <PlacedProductWireframe {...this.props.fallbackProps} />;
    return this.props.children;
  }
}

/**
 * Renders a single product placement in 3D space.
 */
function PlacedProduct({
  placement,
  isSelected,
  isHovered,
  isEditor,
  onClick,
  onPointerOver,
  onPointerOut,
  onObjectChange,
}) {
  const url = placement.product?.resolvedModelUrl ?? placement.product?.modelUrl;
  const { position, rotation, scale } = normalizePlacementTransform(placement);
  const fallbackProps = {
    label: placement.instanceLabel || placement.product?.name || placement.productId,
    assetStatus: placement.product?.modelAsset?.status ?? "NO READY ASSET",
  };
  const setObjectRef = useCallback(
    (object) => onObjectChange?.(placement.id, object),
    [onObjectChange, placement.id],
  );

  const showLabel = !isEditor && (isHovered || isSelected) && placement.instanceLabel;

  return (
    <group
      name={`placement-${placement.id}`}
      ref={setObjectRef}
      position={position}
      rotation={rotation}
      scale={scale}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(placement.id);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        onPointerOver?.(placement.id);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onPointerOut?.(placement.id);
      }}
    >
      {/* Selection ring — editor only */}
      {isEditor && isSelected && (
        <mesh>
          <ringGeometry args={[0.6, 0.75, 32]} />
          <meshBasicMaterial color="#3b82f6" transparent opacity={0.7} depthWrite={false} />
        </mesh>
      )}

      {/* 3D wireframe box — viewer hover only */}
      {!isEditor && isHovered && (
        <mesh position={[0, 0.9, 0]}>
          <boxGeometry args={[1.2, 1.8, 1.2]} />
          <meshBasicMaterial visible={false} />
          <Edges color="#3b82f6" opacity={0.85} transparent />
        </mesh>
      )}

      {/* Hover label (viewer mode only) */}
      {showLabel && (
        <Html center position={[0, 1.8, 0]} distanceFactor={8} zIndexRange={[100, 0]}>
          <div
            style={{
              background: "rgba(0,0,0,0.7)",
              color: "#fff",
              padding: "4px 10px",
              borderRadius: 4,
              fontSize: 13,
              pointerEvents: "none",
              whiteSpace: "nowrap",
            }}
          >
            {placement.instanceLabel}
          </div>
        </Html>
      )}

      {/* 3D model */}
      {url ? (
        <PlacedProductErrorBoundary key={url} fallbackProps={fallbackProps}>
          <Suspense fallback={<PlacedProductWireframe {...fallbackProps} assetStatus="LOADING" />}>
            <PlacedProductModel url={url} />
          </Suspense>
        </PlacedProductErrorBoundary>
      ) : (
        <PlacedProductWireframe {...fallbackProps} />
      )}
    </group>
  );
}

// ─── Scene Lighting ───────────────────────────────────────────────────────────

function SceneLights() {
  return (
    <>
      <ambientLight intensity={0.6} />
      <directionalLight
        castShadow
        position={[5, 10, 5]}
        intensity={1.2}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={0.5}
        shadow-camera-far={50}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={15}
        shadow-camera-bottom={-15}
      />
      <directionalLight position={[-5, 8, -5]} intensity={0.4} />
    </>
  );
}

function ViewerEnvironment({ environmentId }) {
  const environment = getEnvironmentById(environmentId);

  if (!environment) {
    return <SceneLights />;
  }

  return (
    <>
      <ViewerEnvironmentBackground environment={environment} />
      <ViewerEnvironmentErrorBoundary fallback={<SceneLights />}>
        <Suspense fallback={<MainLights environment={environment} />}>
          {environment.hdrPath ? (
            <Environment
              files={environment.hdrPath}
              environmentIntensity={environment.environmentIntensity}
              background={environment.backgroundMode !== "color"}
              backgroundBlurriness={
                environment.backgroundMode === "blurred-hdr"
                  ? environment.backgroundBlurriness
                  : 0
              }
            />
          ) : null}
          <MainLights environment={environment} />
        </Suspense>
      </ViewerEnvironmentErrorBoundary>
    </>
  );
}

function ViewerEnvironmentBackground({ environment }) {
  if (environment.backgroundMode !== "color") {
    return null;
  }

  return (
    <color attach="background" args={[environment.backgroundColor ?? "#f2f0eb"]} />
  );
}

class ViewerEnvironmentErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }

    return this.props.children;
  }
}

// ─── Main Exported Component ─────────────────────────────────────────────────

/**
 * Shared 3D scene component for both the editor and the public viewer.
 *
 * Must be rendered inside a R3F <Canvas>.
 *
 * @param {object}   props
 * @param {object}   props.showroom             - Showroom record (roomConfig, roomTemplate, etc.)
 * @param {Array}    props.placements            - ShowroomProduct records with nested product
 * @param {"editor"|"viewer"|"preview"} props.mode
 * @param {string}   [props.selectedPlacementId] - Highlighted placement in editor
 * @param {boolean}  [props.selectedSpawn]       - Whether spawn marker is selected
 * @param {string}   [props.hoveredPlacementId]  - Hovered placement in viewer
 * @param {function} [props.onPlacementClick]    - Called with placement id
 * @param {function} [props.onPlacementHover]    - Called with placement id or null
 * @param {function} [props.onSpawnClick]        - Called when spawn marker is clicked
 * @param {function} [props.onObjectChange]      - Called with (id, object) for transform reg
 * @param {React.ReactNode} [props.children]     - Extra R3F nodes (TransformControls etc.)
 */
export function ShowroomV2Scene({
  showroom,
  placements = [],
  mode = "viewer",
  environmentId = null,
  selectedPlacementId = null,
  selectedSpawn = false,
  hoveredPlacementId = null,
  onPlacementClick,
  onPlacementHover,
  onSpawnClick,
  onPlacementObjectChange,
  onObjectChange,
  children,
}) {
  const isEditor = mode === "editor";
  const roomConfig = showroom?.roomConfig ?? null;
  const spaceType = showroom?.spaceType ?? "BOUNDED_ROOM";
  const hasEnvironmentOverride = mode !== "editor" && Boolean(getEnvironmentById(environmentId));
  const templateModelUrl =
    spaceType === "TEMPLATE" && showroom?.roomTemplate?.modelAsset
      ? showroom.roomTemplate.modelAsset.resolvedUrl ?? null
      : null;

  // Use onObjectChange if provided (unified), fall back to onPlacementObjectChange
  const handleObjectChange = onObjectChange ?? onPlacementObjectChange;

  const spawnPoint = roomConfig?.spawnPoint ?? null;

  return (
    <group name="showroom-v2-scene">
      {mode === "editor" ? <SceneLights /> : <ViewerEnvironment environmentId={environmentId} />}

      {/* Room geometry: routed by spaceType */}
      {spaceType === "INFINITE_STUDIO" && (
        <InfiniteStudio roomConfig={roomConfig} showBackground={!hasEnvironmentOverride} />
      )}
      {spaceType === "BOUNDED_ROOM" && (
        <BlankRoom
          roomConfig={roomConfig}
          isEditor={isEditor}
          showBackground={!hasEnvironmentOverride}
        />
      )}
      {spaceType === "TEMPLATE" && <RoomTemplateModel url={templateModelUrl} />}

      {/* Spawn marker — editor authoring mode only, hidden in preview/viewer */}
      {isEditor && (
        <SpawnMarker
          spawnPoint={spawnPoint}
          isSelected={selectedSpawn}
          onClick={onSpawnClick}
          onObjectChange={handleObjectChange}
        />
      )}

      {/* Product placements */}
      {placements.map((placement) => (
        <PlacedProduct
          key={placement.id}
          placement={placement}
          isEditor={isEditor}
          isSelected={placement.id === selectedPlacementId}
          isHovered={placement.id === hoveredPlacementId}
          onClick={onPlacementClick}
          onPointerOver={onPlacementHover}
          onPointerOut={() => onPlacementHover?.(null)}
          onObjectChange={handleObjectChange}
        />
      ))}

      {/* Slot for editor-only overlays (TransformControls, helpers, etc.) */}
      {children}
    </group>
  );
}
