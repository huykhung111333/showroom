import { ContactShadows, Edges, Environment, Html, useGLTF } from "@react-three/drei";
import { Component, memo, Suspense, useEffect, useMemo, useRef } from "react";
import { BackSide, Box3, BufferGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { getInfiniteStudioConfig, getRoomDimensions } from "./roomGeometry";
import {
  groupPlacementsForRendering,
  normalizeEditorDisplay,
  placementModelUrl,
  shouldShowEditorBounds,
  shouldShowEditorGrid,
  shouldShowEditorHelpers,
} from "./scenePerformance";
import { createPaddedBounds } from "./editorInteraction";

const noopRaycast = () => null;

function Model({ disableRaycast = false, onBounds, onLoad, onModelRef, url }) {
  const { scene } = useGLTF(url);
  const cloned = useMemo(() => {
    const next = clone(scene);
    if (disableRaycast) {
      next.traverse((child) => {
        if (child.isMesh) child.raycast = noopRaycast;
      });
    }
    return next;
  }, [disableRaycast, scene]);
  useEffect(() => {
    onModelRef?.(cloned);
    onBounds?.(measureLocalBounds(scene));
    onLoad?.(url);
    return () => onModelRef?.(null);
  }, [cloned, onBounds, onLoad, onModelRef, scene, url]);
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

function BlankRoom({ hideBackdrop, roomConfig }) {
  const dims = getRoomDimensions(roomConfig);
  const floorColor = roomConfig?.floorColor ?? roomConfig?.floorConfig?.color ?? "#ffffff";
  const wallColor = roomConfig?.wallColor ?? "#f3f4f6";
  const floorSize = Math.max(dims.width, dims.depth);
  return (
    <group name="blank-room">
      {!hideBackdrop && <StudioBackdrop bottom={wallColor} top="#f8fafc" />}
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
      <RoomBaseboard dims={dims} />
      <FloorSheen size={floorSize} bounded />
    </group>
  );
}

function InfiniteStudio({ hideBackdrop, roomConfig }) {
  const cfg = getInfiniteStudioConfig(roomConfig);
  const floorSize = cfg.workspaceRadius * 2;
  return (
    <group name="infinite-studio">
      {!hideBackdrop && <StudioBackdrop bottom={roomConfig?.backgroundColor ?? "#eef4fb"} top="#fbfdff" />}
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[floorSize, floorSize]} />
        <meshStandardMaterial color={roomConfig?.floorColor ?? "#ffffff"} roughness={0.95} />
      </mesh>
      <FloorSheen size={floorSize} />
      <ContactShadows position={[0, 0.001, 0]} opacity={0.3} scale={cfg.workspaceRadius} blur={2.5} far={8} />
    </group>
  );
}

function EditorEnvironment({ display, roomConfig, spaceType }) {
  if (!shouldShowEditorGrid(display)) return null;
  const normalized = normalizeEditorDisplay(display);
  const technical = normalized.mode === "Technical";
  const size = spaceType === "BOUNDED_ROOM"
    ? Math.max(getRoomDimensions(roomConfig).width, getRoomDimensions(roomConfig).depth)
    : getInfiniteStudioConfig(roomConfig).workspaceRadius * 2;
  return (
    <group name="editor-environment">
      <EditorGrid size={size} technical={technical} />
      {shouldShowEditorHelpers(display) && <WorldAxisHelper size={Math.min(size * 0.18, 4)} />}
    </group>
  );
}

const Placement = memo(function Placement({
  bounds,
  display,
  hovered,
  mode,
  onBounds,
  onClick,
  onDoubleClick,
  onModelLoad,
  onModelRef,
  onObjectRef,
  onPointerOut,
  onPointerOver,
  placement,
  selected,
}) {
  const hidden = placement.visible === false;
  if (hidden && !(mode === "editor" && selected)) return null;
  const canInteract = mode === "editor" || placement.isInteractive !== false;
  const position = vec3(placement.position, [0, 0, 0]);
  const rotation = vec3(placement.rotation, [0, 0, 0]);
  const scale = vec3(placement.scale, [1, 1, 1]);
  const label = placement.instanceLabel || placement.linkedProduct?.name || placement.asset?.key || "Placement";
  const url = placementModelUrl(placement);
  const showLabel = mode !== "editor" && hovered;
  const showBounds = mode === "editor" && shouldShowEditorBounds(display) && (selected || hovered || placement.editorLocked || hidden);
  return (
    <group
      name={`placement-${placement.id}`}
      ref={(object) => onObjectRef?.(placement.id, object)}
      position={position}
      rotation={rotation}
      scale={scale}
    >
      <PlacementHitProxy
        bounds={bounds}
        canInteract={canInteract}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onPointerOut={onPointerOut}
        onPointerOver={onPointerOver}
        placementId={placement.id}
      />
      {selected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} userData={{ floorSnapHelper: true }}>
          <ringGeometry args={[0.7, 0.85, 48]} />
          <meshBasicMaterial color={placement.editorLocked ? "#94a3b8" : "#2563eb"} transparent opacity={0.8} depthWrite={false} />
        </mesh>
      )}
      {showBounds && <PlacementBounds bounds={bounds} hidden={hidden} hovered={hovered} locked={placement.editorLocked} selected={selected} />}
      {selected && shouldShowEditorHelpers(display) && <PivotMarker />}
      {placement.editorLocked && shouldShowEditorHelpers(display) && <PlacementBadge bounds={bounds} label="Locked" tone="locked" />}
      {hidden && <HiddenPlacementGhost bounds={bounds} />}
      {showLabel && (
        <Html center position={[0, 1.8, 0]} distanceFactor={8}>
          <div className="v2-hover-label">{label}</div>
        </Html>
      )}
      {!hidden && url ? (
        <Suspense fallback={<ModelFallback label={label} />}>
          <Model
            disableRaycast={mode === "editor"}
            onBounds={(nextBounds) => onBounds?.(placement.id, nextBounds)}
            onLoad={onModelLoad}
            onModelRef={(object) => onModelRef?.(placement.id, object)}
            url={url}
          />
        </Suspense>
      ) : !hidden ? (
        <ModelFallback label={label} status="No model URL" />
      ) : null}
    </group>
  );
});

function PlacementHitProxy({ bounds, canInteract, onClick, onDoubleClick, onPointerOver, onPointerOut, placementId }) {
  const hitBounds = createPaddedBounds(bounds);
  return (
    <mesh
      name={`placement-hit-${placementId}`}
      position={hitBounds.center}
      userData={{ placementHitProxy: true }}
      onClick={(event) => {
        if (!canInteract) return;
        event.stopPropagation();
        onClick?.(placementId);
      }}
      onDoubleClick={(event) => {
        if (!canInteract) return;
        event.stopPropagation();
        onDoubleClick?.(placementId);
      }}
      onPointerOver={(event) => {
        if (!canInteract) return;
        event.stopPropagation();
        onPointerOver?.(placementId);
      }}
      onPointerOut={(event) => {
        if (!canInteract) return;
        event.stopPropagation();
        onPointerOut?.(placementId);
      }}
    >
      <boxGeometry args={hitBounds.size} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}

function InstancedPlacementGroup({ boundsByPlacementId, display, group, hoveredPlacementId, mode, onBounds, onClick, onDoubleClick, onModelLoad, onPointerOut, onPointerOver, onObjectRef, selectedPlacementId }) {
  const { scene } = useGLTF(group.url);
  const instancePlan = useMemo(() => createInstancePlan(scene), [scene]);
  const groupBounds = useMemo(() => measureLocalBounds(scene), [scene]);

  useEffect(() => {
    for (const placement of group.placements) onBounds?.(placement.id, groupBounds);
    onModelLoad?.(group.url);
  }, [group.placements, group.url, groupBounds, onBounds, onModelLoad]);

  if (!instancePlan.supported) {
    return group.placements.map((placement) => (
      <Placement
        key={placement.id}
        bounds={boundsByPlacementId?.[placement.id]}
        display={display}
        hovered={placement.id === hoveredPlacementId}
        mode={mode}
        onBounds={onBounds}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onModelLoad={onModelLoad}
        onObjectRef={onObjectRef}
        onPointerOut={onPointerOut}
        onPointerOver={onPointerOver}
        placement={placement}
        selected={placement.id === selectedPlacementId}
      />
    ));
  }

  return (
    <group name={`instanced-${group.key}`}>
      {instancePlan.meshes.map((entry, meshIndex) => (
        <PlacementInstances key={`${group.key}-${meshIndex}`} entry={entry} placements={group.placements} />
      ))}
      {group.placements.map((placement) => (
        <PlacementProxyOnly
          key={placement.id}
          bounds={boundsByPlacementId?.[placement.id] ?? groupBounds}
          display={display}
          hovered={placement.id === hoveredPlacementId}
          mode={mode}
          onClick={onClick}
          onDoubleClick={onDoubleClick}
          onObjectRef={onObjectRef}
          onPointerOut={onPointerOut}
          onPointerOver={onPointerOver}
          placement={placement}
          selected={placement.id === selectedPlacementId}
        />
      ))}
    </group>
  );
}

function PlacementInstances({ entry, placements }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    placements.forEach((placement, index) => {
      ref.current.setMatrixAt(index, placementMatrix(placement).multiply(entry.matrix));
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [entry.matrix, placements]);

  return (
    <instancedMesh
      ref={ref}
      args={[entry.geometry, entry.material, placements.length]}
      castShadow={entry.castShadow}
      receiveShadow={entry.receiveShadow}
      frustumCulled
    />
  );
}

function PlacementProxyOnly({ bounds, display, hovered, mode, onClick, onDoubleClick, onObjectRef, onPointerOut, onPointerOver, placement, selected }) {
  const canInteract = mode === "editor" || placement.isInteractive !== false;
  const position = vec3(placement.position, [0, 0, 0]);
  const rotation = vec3(placement.rotation, [0, 0, 0]);
  const scale = vec3(placement.scale, [1, 1, 1]);
  return (
    <group
      name={`placement-proxy-${placement.id}`}
      ref={(object) => onObjectRef?.(placement.id, object)}
      position={position}
      rotation={rotation}
      scale={scale}
    >
      <PlacementHitProxy
        bounds={bounds}
        canInteract={canInteract}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onPointerOut={onPointerOut}
        onPointerOver={onPointerOver}
        placementId={placement.id}
      />
      {selected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} userData={{ floorSnapHelper: true }}>
          <ringGeometry args={[0.7, 0.85, 48]} />
          <meshBasicMaterial color={placement.editorLocked ? "#94a3b8" : "#2563eb"} transparent opacity={0.8} depthWrite={false} />
        </mesh>
      )}
      {shouldShowEditorBounds(display) && (selected || hovered || placement.editorLocked) && (
        <PlacementBounds bounds={bounds} hovered={hovered} locked={placement.editorLocked} selected={selected} />
      )}
      {selected && shouldShowEditorHelpers(display) && <PivotMarker />}
      {placement.editorLocked && shouldShowEditorHelpers(display) && <PlacementBadge bounds={bounds} label="Locked" tone="locked" />}
    </group>
  );
}

export function ShowroomV2Scene({
  boundsByPlacementId = {},
  editorDisplay,
  showroom,
  placements = [],
  mode = "viewer",
  selectedPlacementId = null,
  hoveredPlacementId = null,
  onPlacementClick,
  onPlacementDoubleClick,
  onPlacementBounds,
  onPlacementHover,
  onPlacementModelLoad,
  onPlacementObjectRef,
  onPlacementModelRef,
  children,
}) {
  const roomConfig = showroom?.roomConfig ?? {};
  const environmentConfig = showroom?.environmentConfig ?? {};
  const lighting = showroom?.lightingConfig ?? {};
  const spaceType = showroom?.spaceType ?? "INFINITE_STUDIO";
  const display = normalizeEditorDisplay(editorDisplay);
  const showHdrBackground = Boolean(environmentConfig?.hdrPublicUrl) && environmentConfig?.hdrReady !== false && environmentConfig?.showBackground === true;
  const { clonePlacements, instancedGroups } = useMemo(
    () => groupPlacementsForRendering(placements, { selectedPlacementId }),
    [placements, selectedPlacementId],
  );
  const clearHover = useMemo(() => () => onPlacementHover?.(null), [onPlacementHover]);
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
      <ShowroomEnvironment config={environmentConfig} showBackground={showHdrBackground} />
      {spaceType === "INFINITE_STUDIO" ? (
        <InfiniteStudio hideBackdrop={showHdrBackground} roomConfig={roomConfig} />
      ) : (
        <BlankRoom hideBackdrop={showHdrBackground} roomConfig={roomConfig} />
      )}
      {mode === "editor" && <EditorEnvironment display={display} roomConfig={roomConfig} spaceType={spaceType} />}
      {clonePlacements.map((placement) => (
        <Placement
          key={placement.id}
          bounds={boundsByPlacementId[placement.id]}
          display={display}
          mode={mode}
          placement={placement}
          selected={placement.id === selectedPlacementId}
          hovered={placement.id === hoveredPlacementId}
          onBounds={onPlacementBounds}
          onClick={onPlacementClick}
          onDoubleClick={onPlacementDoubleClick}
          onPointerOver={onPlacementHover}
          onPointerOut={clearHover}
          onModelLoad={onPlacementModelLoad}
          onObjectRef={onPlacementObjectRef}
          onModelRef={onPlacementModelRef}
        />
      ))}
      {instancedGroups.map((group) => (
        <Suspense key={group.key} fallback={group.placements.map((placement) => <ModelFallback key={placement.id} label={placement.instanceLabel || placement.asset?.key} />)}>
          <InstancedPlacementGroup
            boundsByPlacementId={boundsByPlacementId}
            display={display}
            group={group}
            hoveredPlacementId={hoveredPlacementId}
            mode={mode}
            onBounds={onPlacementBounds}
            onClick={onPlacementClick}
            onDoubleClick={onPlacementDoubleClick}
            onModelLoad={onPlacementModelLoad}
            onObjectRef={onPlacementObjectRef}
            onPointerOut={clearHover}
            onPointerOver={onPlacementHover}
            selectedPlacementId={selectedPlacementId}
          />
        </Suspense>
      ))}
      {children}
    </group>
  );
}

function ShowroomEnvironment({ config, showBackground }) {
  const hdrUrl = config?.hdrPublicUrl;
  if (!hdrUrl || config?.hdrReady === false) return null;
  return (
    <EnvironmentErrorBoundary url={hdrUrl}>
      <Suspense fallback={null}>
        <Environment
          files={hdrUrl}
          background={showBackground}
          backgroundBlurriness={clampNumber(config.backgroundBlurriness, 0, 1, 0.35)}
          environmentIntensity={clampNumber(config.intensity, 0, 3, 1)}
        />
      </Suspense>
    </EnvironmentErrorBoundary>
  );
}

class EnvironmentErrorBoundary extends Component {
  state = { failed: false, url: this.props.url };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(props, state) {
    return props.url !== state.url ? { failed: false, url: props.url } : null;
  }

  componentDidCatch(error) {
    console.warn("HDR environment failed to load; using neutral lighting.", error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function StudioBackdrop({ bottom, top }) {
  return (
    <mesh name="studio-backdrop" position={[0, 16, 0]}>
      <sphereGeometry args={[60, 32, 16]} />
      <shaderMaterial
        side={BackSide}
        depthWrite={false}
        uniforms={{ topColor: { value: colorToVec3(top) }, bottomColor: { value: colorToVec3(bottom) } }}
        vertexShader="varying vec3 vWorldPosition; void main() { vec4 worldPosition = modelMatrix * vec4(position, 1.0); vWorldPosition = worldPosition.xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
        fragmentShader="uniform vec3 topColor; uniform vec3 bottomColor; varying vec3 vWorldPosition; void main() { float h = normalize(vWorldPosition).y * 0.5 + 0.5; gl_FragColor = vec4(mix(bottomColor, topColor, smoothstep(0.0, 0.9, h)), 1.0); }"
      />
    </mesh>
  );
}

function FloorSheen({ bounded = false, size }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}>
      <ringGeometry args={[bounded ? Math.max(0.2, size * 0.08) : Math.max(1, size * 0.12), Math.max(2, size * 0.5), 96]} />
      <meshBasicMaterial color="#dbeafe" transparent opacity={bounded ? 0.04 : 0.055} depthWrite={false} />
    </mesh>
  );
}

function RoomBaseboard({ dims }) {
  const color = "#d9e2ec";
  return (
    <group name="room-baseboard">
      <mesh position={[0, 0.08, -dims.depth / 2 + 0.14]}>
        <boxGeometry args={[dims.width, 0.16, 0.06]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
      <mesh position={[-dims.width / 2 + 0.14, 0.08, 0]}>
        <boxGeometry args={[0.06, 0.16, dims.depth]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
      <mesh position={[dims.width / 2 - 0.14, 0.08, 0]}>
        <boxGeometry args={[0.06, 0.16, dims.depth]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
    </group>
  );
}

function EditorGrid({ size, technical }) {
  const major = useMemo(() => createGridGeometry(size, technical ? 1 : 2), [size, technical]);
  const minor = useMemo(() => createGridGeometry(size, technical ? 0.25 : 0.5, technical ? 1 : 2), [size, technical]);
  return (
    <group name="editor-grid" position={[0, 0.006, 0]}>
      <lineSegments geometry={minor}>
        <lineBasicMaterial color="#94a3b8" transparent opacity={technical ? 0.2 : 0.12} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={major}>
        <lineBasicMaterial color="#64748b" transparent opacity={technical ? 0.38 : 0.22} depthWrite={false} />
      </lineSegments>
      <AxisLine axis="x" size={size} />
      <AxisLine axis="z" size={size} />
    </group>
  );
}

function AxisLine({ axis, size }) {
  const geometry = useMemo(() => {
    const half = size / 2;
    const points = axis === "x" ? [-half, 0, 0, half, 0, 0] : [0, 0, -half, 0, 0, half];
    const next = new BufferGeometry();
    next.setAttribute("position", new Float32BufferAttribute(points, 3));
    return next;
  }, [axis, size]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color={axis === "x" ? "#ef4444" : "#2563eb"} transparent opacity={0.42} depthWrite={false} />
    </lineSegments>
  );
}

function WorldAxisHelper({ size }) {
  return (
    <group name="world-axis-helper" position={[0, 0.02, 0]}>
      <AxisRod color="#ef4444" label="X" position={[size / 2, 0, 0]} rotation={[0, 0, -Math.PI / 2]} size={size} />
      <AxisRod color="#22c55e" label="Y" position={[0, size / 2, 0]} size={size} />
      <AxisRod color="#2563eb" label="Z" position={[0, 0, size / 2]} rotation={[Math.PI / 2, 0, 0]} size={size} />
    </group>
  );
}

function AxisRod({ color, label, position, rotation = [0, 0, 0], size }) {
  return (
    <group rotation={rotation}>
      <mesh position={[0, size / 2, 0]}>
        <cylinderGeometry args={[0.012, 0.012, size, 8]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <Html center position={position} distanceFactor={10}>
        <span className="v2-axis-label">{label}</span>
      </Html>
    </group>
  );
}

function PlacementBounds({ bounds, hidden = false, hovered = false, locked = false, selected = false }) {
  const resolved = resolveBounds(bounds);
  const color = hidden ? "#f59e0b" : locked ? "#94a3b8" : selected ? "#2563eb" : "#38bdf8";
  return (
    <mesh position={resolved.center}>
      <boxGeometry args={resolved.size} />
      <meshBasicMaterial transparent opacity={hidden ? 0.055 : 0} depthWrite={false} color={color} />
      <Edges color={color} />
      {hovered && !selected && <Edges color="#60a5fa" />}
    </mesh>
  );
}

function PivotMarker() {
  return (
    <group name="placement-pivot" position={[0, 0.05, 0]}>
      <mesh>
        <sphereGeometry args={[0.07, 16, 8]} />
        <meshBasicMaterial color="#2563eb" />
      </mesh>
    </group>
  );
}

function HiddenPlacementGhost({ bounds }) {
  const resolved = resolveBounds(bounds);
  return (
    <mesh position={resolved.center}>
      <boxGeometry args={resolved.size} />
      <meshBasicMaterial color="#f59e0b" transparent opacity={0.08} depthWrite={false} />
    </mesh>
  );
}

function PlacementBadge({ bounds, label, tone }) {
  const resolved = resolveBounds(bounds);
  return (
    <Html center position={[resolved.center[0], resolved.center[1] + resolved.size[1] / 2 + 0.25, resolved.center[2]]} distanceFactor={10}>
      <span className={`v2-placement-canvas-badge v2-placement-canvas-badge--${tone}`}>{label}</span>
    </Html>
  );
}

function createInstancePlan(scene) {
  const meshes = [];
  let supported = true;
  scene.updateWorldMatrix?.(true, true);
  scene.traverse((child) => {
    if (!child.isMesh) return;
    if (child.isSkinnedMesh || child.morphTargetInfluences || !child.geometry || !child.material) {
      supported = false;
      return;
    }
    meshes.push({
      castShadow: child.castShadow,
      geometry: child.geometry,
      material: child.material,
      matrix: child.matrixWorld.clone(),
      receiveShadow: child.receiveShadow,
    });
  });
  return { supported: supported && meshes.length > 0, meshes };
}

function placementMatrix(placement) {
  const position = new Vector3(...vec3(placement.position, [0, 0, 0]));
  const rotation = new Euler(...vec3(placement.rotation, [0, 0, 0]));
  const quaternion = new Quaternion().setFromEuler(rotation);
  const scale = new Vector3(...vec3(placement.scale, [1, 1, 1]));
  return new Matrix4().compose(position, quaternion, scale);
}

function createGridGeometry(size, step, skipEvery = null) {
  const half = size / 2;
  const lines = [];
  const count = Math.floor(size / step);
  for (let index = -count; index <= count; index += 1) {
    const value = Number((index * step).toFixed(4));
    if (Math.abs(value) > half) continue;
    if (skipEvery && Math.abs(value % skipEvery) < 0.0001) continue;
    lines.push(-half, 0, value, half, 0, value);
    lines.push(value, 0, -half, value, 0, half);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(lines, 3));
  return geometry;
}

function measureLocalBounds(object) {
  if (!object) return null;
  object.updateWorldMatrix?.(true, true);
  const box = new Box3().setFromObject(object);
  if (box.isEmpty()) return null;
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  return { center: center.toArray(), size: size.toArray() };
}

function resolveBounds(bounds) {
  const size = vec3(bounds?.size, [1.2, 1.8, 1.2]).map((value) => Math.max(0.05, Number(value) || 0.05));
  const center = vec3(bounds?.center, [0, size[1] / 2, 0]);
  return { center, size };
}

function colorToVec3(hex) {
  const value = String(hex || "#ffffff").replace("#", "");
  const full = value.length === 3 ? value.split("").map((char) => `${char}${char}`).join("") : value;
  const number = Number.parseInt(full, 16);
  if (!Number.isFinite(number)) return new Vector3(1, 1, 1);
  return new Vector3(((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255);
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function vec3(value, fallback) {
  return Array.isArray(value) && value.length === 3 ? value : fallback;
}
