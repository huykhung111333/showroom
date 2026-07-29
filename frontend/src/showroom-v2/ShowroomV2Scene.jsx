import { ContactShadows, Edges, Environment, Grid, Html, useGLTF, useTexture } from "@react-three/drei";
import { Component, memo, Suspense, useEffect, useMemo, useRef } from "react";
import { BackSide, Box3, BufferGeometry, DoubleSide, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

RectAreaLightUniformsLib.init();
import { DefaultStudioEnvironment } from "../canvas/DefaultStudioEnvironment";
import {
  CONTACT_SHADOW_DEFAULTS,
  DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
} from "../canvas/sceneRenderDefaults";
import { getInfiniteStudioConfig, getRoomDimensions, getVisitorShape } from "./roomGeometry";
import {
  groupPlacementsForRendering,
  normalizeEditorDisplay,
  placementModelUrl,
  shouldShowEditorBounds,
  shouldShowEditorGrid,
  shouldShowEditorHelpers,
} from "./scenePerformance";
import { createPaddedBounds, resolvePlacementBounds } from "./editorInteraction";
import {
  applyCeilingLightShadowBudget,
  CEILING_LIGHT_TYPES,
  selectRenderableCeilingLights,
} from "./ceilingLights";
import { resolveShowroomLightingRuntime } from "./showroomLightingRuntime";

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

const IMAGE_PLANE_DEFAULT_WIDTH = 2;

// Renders an IMAGE-kind placement as a textured plane instead of a GLTF
// scene. Pivot sits at the plane's base (like a model resting on the floor)
// so default bounds/selection behavior matches Model's convention.
// No dispose-on-unmount here: useTexture caches the loaded texture by URL
// across the whole app, so if two placements share the same image asset
// they share one texture instance. Disposing it when the first placement
// unmounts would break every other placement still rendering that texture.
function ImagePlane({ disableRaycast = false, onBounds, onLoad, url, width = IMAGE_PLANE_DEFAULT_WIDTH }) {
  const texture = useTexture(url);
  const height = useMemo(() => {
    const image = texture.image;
    const aspect = image?.width && image?.height ? image.height / image.width : 1;
    return width * aspect;
  }, [texture, width]);
  useEffect(() => {
    onBounds?.({ center: [0, height / 2, 0], size: [width, height, 0.05] });
    onLoad?.(url);
  }, [height, onBounds, onLoad, url, width]);
  return (
    <mesh position={[0, height / 2, 0]} raycast={disableRaycast ? noopRaycast : undefined}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial map={texture} transparent />
    </mesh>
  );
}

// Placeholder shown via Suspense while a model streams in. This used to also
// render an <Html> text label ("Bàn 1 — Loading"), but drei's Html defaults to
// an enormous z-index (zIndexRange up to ~16.7M) specifically so it always
// sits above the canvas — which meant it always painted on top of the
// editor's/viewer's full-cover loading overlay too, no matter how high that
// overlay's own z-index was set. Since both call sites now always hide this
// behind that overlay while it's relevant, the label added nothing but a
// z-index fight; the wireframe box alone is enough of a placeholder.
function ModelFallback() {
  return (
    <mesh>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#f59e0b" wireframe />
    </mesh>
  );
}

// Persistent (not transient) indicator for a placement with no asset URL at
// all — unlike ModelFallback above, this isn't covered by the loading
// overlay (there is nothing to load, so it stays visible indefinitely), so it
// keeps the Html label — an admin actually needs to see which placement is
// broken.
function MissingModelPlaceholder({ label }) {
  return (
    <group>
      <mesh>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#f59e0b" wireframe />
      </mesh>
      <Html center position={[0, 0.85, 0]} distanceFactor={8}>
        <div className="v2-asset-placeholder">
          <strong>{label || "Model"}</strong>
          <span>No model URL</span>
        </div>
      </Html>
    </group>
  );
}

function clampFloorRoughness(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : 0.9;
}

// Solid-color floor plane, with an optional shader-based grid overlay drawn
// slightly above it (drei's <Grid> — cheap, no texture upload) when the
// admin picks the "Grid lines" floor pattern.
function FloorSurface({ color, gridColor, gridSize, pattern, roughness, sizeX, sizeZ }) {
  return (
    <>
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[sizeX, sizeZ]} />
        <meshStandardMaterial color={color} roughness={roughness} />
      </mesh>
      {pattern === "grid" && (
        <Grid
          args={[sizeX, sizeZ]}
          position={[0, 0.003, 0]}
          cellSize={gridSize}
          cellThickness={0.7}
          cellColor={gridColor}
          sectionSize={gridSize}
          sectionThickness={0.7}
          sectionColor={gridColor}
          fadeDistance={Math.max(sizeX, sizeZ) * 1.3}
          fadeStrength={1.5}
        />
      )}
    </>
  );
}

function BlankRoom({ hideBackdrop, roomConfig }) {
  const dims = getRoomDimensions(roomConfig);
  const floorColor = roomConfig?.floorColor ?? roomConfig?.floorConfig?.color ?? "#ffffff";
  const wallColor = roomConfig?.wallColor ?? "#f3f4f6";
  const floorSize = Math.max(dims.width, dims.depth);
  const floorRoughness = clampFloorRoughness(roomConfig?.floorRoughness);
  const floorPattern = roomConfig?.floorPattern === "grid" ? "grid" : "solid";
  const floorGridColor = roomConfig?.floorGridColor ?? "#64748b";
  const floorGridSize = Number(roomConfig?.floorGridSize) > 0 ? Number(roomConfig.floorGridSize) : 1;
  const floorVisible = roomConfig?.floorVisible !== false;
  const wallsVisible = roomConfig?.wallsVisible !== false;
  return (
    <group name="blank-room">
      {!hideBackdrop && <StudioBackdrop bottom={wallColor} top="#f8fafc" />}
      {floorVisible && (
        <>
          <FloorSurface
            color={floorColor}
            gridColor={floorGridColor}
            gridSize={floorGridSize}
            pattern={floorPattern}
            roughness={floorRoughness}
            sizeX={dims.width}
            sizeZ={dims.depth}
          />
          <FloorSheen size={floorSize} bounded />
        </>
      )}
      {wallsVisible && (
        <>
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
        </>
      )}
    </group>
  );
}

function InfiniteStudio({ hideBackdrop, roomConfig, shadowsEnabled = true }) {
  const cfg = getInfiniteStudioConfig(roomConfig);
  const floorSize = cfg.workspaceRadius * 2;
  const floorRoughness = clampFloorRoughness(roomConfig?.floorRoughness);
  const floorPattern = roomConfig?.floorPattern === "grid" ? "grid" : "solid";
  const floorGridColor = roomConfig?.floorGridColor ?? "#64748b";
  const floorGridSize = Number(roomConfig?.floorGridSize) > 0 ? Number(roomConfig.floorGridSize) : 1;
  return (
    <group name="infinite-studio">
      {!hideBackdrop && <StudioBackdrop bottom={roomConfig?.backgroundColor ?? "#eef4fb"} top="#fbfdff" />}
      <FloorSurface
        color={roomConfig?.floorColor ?? "#ffffff"}
        gridColor={floorGridColor}
        gridSize={floorGridSize}
        pattern={floorPattern}
        roughness={floorRoughness}
        sizeX={floorSize}
        sizeZ={floorSize}
      />
      <FloorSheen size={floorSize} />
      {shadowsEnabled && <ContactShadows position={[0, 0.001, 0]} scale={cfg.workspaceRadius} {...CONTACT_SHADOW_DEFAULTS} />}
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
      {spaceType === "INFINITE_STUDIO" && <VisitorBoundaryGizmo roomConfig={roomConfig} />}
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
        // No distanceFactor — that scales the label's size with camera
        // distance (drei's Html defaults distanceFactor=undefined to a
        // constant, unscaled size), which read as the name growing/shrinking
        // pointlessly as the visitor moved rather than staying legible.
        <Html center position={[0, 1.8, 0]}>
          <div className="v2-hover-label">{label}</div>
        </Html>
      )}
      {!hidden && url ? (
        <Suspense fallback={<ModelFallback />}>
          {placement.asset?.kind === "IMAGE" ? (
            <ImagePlane
              disableRaycast={mode === "editor"}
              onBounds={(nextBounds) => onBounds?.(placement.id, nextBounds)}
              onLoad={onModelLoad}
              url={url}
            />
          ) : (
            <Model
              disableRaycast={mode === "editor"}
              onBounds={(nextBounds) => onBounds?.(placement.id, nextBounds)}
              onLoad={onModelLoad}
              onModelRef={(object) => onModelRef?.(placement.id, object)}
              url={url}
            />
          )}
        </Suspense>
      ) : !hidden ? (
        <MissingModelPlaceholder label={label} />
      ) : null}
    </group>
  );
});

// A waypoint marker's hit sphere is a small, deliberately-aimed-at target; a
// placement's hit box is a loose padded region around a whole model and can
// easily overlap a nearby marker. If the ray crosses both, assume the click
// was meant for the marker and don't consume it here — leave it unhandled
// (no stopPropagation) so it falls through to the marker's own handler.
function rayAlsoHitsWaypointMarker(event) {
  return Boolean(event.intersections?.some((hit) => hit.object?.userData?.waypointMarker));
}

function PlacementHitProxy({ bounds, canInteract, onClick, onDoubleClick, onPointerOver, onPointerOut, placementId }) {
  const hitBounds = createPaddedBounds(bounds);
  return (
    <mesh
      name={`placement-hit-${placementId}`}
      position={hitBounds.center}
      userData={{ placementHitProxy: true, placementId }}
      onClick={(event) => {
        if (!canInteract || rayAlsoHitsWaypointMarker(event)) return;
        event.stopPropagation();
        onClick?.(placementId, event);
      }}
      onDoubleClick={(event) => {
        if (!canInteract || rayAlsoHitsWaypointMarker(event)) return;
        event.stopPropagation();
        onDoubleClick?.(placementId, event);
      }}
      onPointerOver={(event) => {
        if (!canInteract || rayAlsoHitsWaypointMarker(event)) return;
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
  selectedLightId = null,
  hoveredPlacementId = null,
  onPlacementClick,
  onPlacementDoubleClick,
  onPlacementBounds,
  onPlacementHover,
  onPlacementModelLoad,
  onPlacementObjectRef,
  onPlacementModelRef,
  onLightClick,
  showLightHelpers = true,
  shadowMapSize = 2048,
  children,
}) {
  const roomConfig = showroom?.roomConfig ?? {};
  const environmentConfig = showroom?.environmentConfig ?? {};
  const lighting = useMemo(
    () => showroom?.lightingConfig ?? {},
    [showroom?.lightingConfig],
  );
  const lightingRuntime = useMemo(() => resolveShowroomLightingRuntime(lighting), [lighting]);
  const spaceType = showroom?.spaceType ?? "INFINITE_STUDIO";
  const display = normalizeEditorDisplay(editorDisplay);
  const showHdrBackground = Boolean(environmentConfig?.hdrPublicUrl) && environmentConfig?.hdrReady !== false && environmentConfig?.showBackground === true;
  const { clonePlacements, instancedGroups } = useMemo(
    () => groupPlacementsForRendering(placements, { selectedPlacementId }),
    [placements, selectedPlacementId],
  );
  const clearHover = useMemo(() => () => onPlacementHover?.(null), [onPlacementHover]);
  // Fit the shadow camera to where content actually is. Unlike the single-
  // product scenes (models are ~2 units), showroom models sit at real scale in
  // a room of variable size, so a fixed frustum would either waste resolution
  // (infinite studio's 100-unit floor) or clip (large placements). Size a
  // symmetric, origin-centred frustum to the placement reach plus the room
  // floor, clamped so a lone small product still gets crisp shadows and a
  // sprawling scene never tanks shadow-map resolution / FPS.
  const shadowHalfExtent = useMemo(() => {
    let reach = 0;
    for (const placement of placements ?? []) {
      const [x, , z] = vec3(placement.position, [0, 0, 0]);
      reach = Math.max(reach, Math.abs(x), Math.abs(z));
    }
    if (spaceType !== "INFINITE_STUDIO") {
      const dims = getRoomDimensions(showroom?.roomConfig);
      reach = Math.max(reach, dims.width / 2, dims.depth / 2);
    }
    return Math.min(30, Math.max(6, reach + 4));
  }, [placements, spaceType, showroom?.roomConfig]);
  const shadowsEnabled = lightingRuntime.shadowsEnabled;
  return (
    <group name="showroom-v2-scene">
      {lightingRuntime.ambient.enabled && lightingRuntime.ambient.kind === "ambient" && (
        <ambientLight
          intensity={lightingRuntime.ambient.intensity}
          color={lightingRuntime.ambient.color}
        />
      )}
      {lightingRuntime.ambient.enabled && lightingRuntime.ambient.kind === "hemisphere" && (
        <hemisphereLight
          intensity={lightingRuntime.ambient.intensity}
          color={lightingRuntime.ambient.color}
          groundColor={lightingRuntime.ambient.groundColor}
        />
      )}
      {lightingRuntime.key.enabled && (
        <directionalLight
          castShadow={shadowsEnabled}
          position={lightingRuntime.key.position}
          color={lightingRuntime.key.color}
          intensity={lightingRuntime.key.intensity}
          shadow-mapSize={[shadowMapSize, shadowMapSize]}
          shadow-bias={-0.00005}
          shadow-normalBias={0.03}
        >
          {/* Frustum fit to content (see shadowHalfExtent). Constructed via args
              so the projection recomputes when the extent changes; keyed so the
              camera is rebuilt rather than mutated in place. */}
          <orthographicCamera
            key={shadowHalfExtent}
            attach="shadow-camera"
            args={[-shadowHalfExtent, shadowHalfExtent, shadowHalfExtent, -shadowHalfExtent, 1, shadowHalfExtent * 2 + 30]}
          />
        </directionalLight>
      )}
      {lightingRuntime.fill.enabled && (
        <directionalLight
          position={lightingRuntime.fill.position}
          color={lightingRuntime.fill.color}
          intensity={lightingRuntime.fill.intensity}
        />
      )}
      <CeilingLights
        lights={lighting.ceilingLights}
        intensityScale={lightingRuntime.ceilingIntensityScale}
        mode={mode}
        selectedLightId={selectedLightId}
        onLightClick={onLightClick}
        showHelpers={showLightHelpers}
        shadowsEnabled={shadowsEnabled}
      />
      <ShowroomEnvironment
        config={environmentConfig}
        showBackground={showHdrBackground}
        studioIntensity={lightingRuntime.studioEnvironmentIntensity}
      />
      {spaceType === "INFINITE_STUDIO" ? (
        <InfiniteStudio hideBackdrop={showHdrBackground} roomConfig={roomConfig} shadowsEnabled={shadowsEnabled} />
      ) : (
        <BlankRoom hideBackdrop={showHdrBackground} roomConfig={roomConfig} />
      )}
      {mode === "editor" && <EditorEnvironment display={display} roomConfig={roomConfig} spaceType={spaceType} />}
      {clonePlacements.map((placement) => (
        <Placement
          key={placement.id}
          bounds={resolvePlacementBounds(placement, boundsByPlacementId[placement.id])}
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
        <Suspense
          key={group.key}
          fallback={(
            <group name={`instanced-fallback-${group.key}`}>
              {group.placements.map((placement) => <ModelFallback key={placement.id} />)}
            </group>
          )}
        >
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

function CeilingLights({ intensityScale, lights, mode, selectedLightId, onLightClick, showHelpers = true, shadowsEnabled = true }) {
  const normalizedLights = useMemo(
    () => mode === "viewer"
      ? selectRenderableCeilingLights(lights)
      : applyCeilingLightShadowBudget(lights),
    [lights, mode],
  );
  return (
    <group name="showroom-ceiling-lights">
      {normalizedLights.map((light, index) => (
        <CeilingLight
          key={`${light.id}-${index}`}
          intensityScale={intensityScale}
          light={light}
          mode={mode}
          selected={light.id === selectedLightId}
          onClick={onLightClick}
          showHelper={showHelpers || light.id === selectedLightId}
          shadowsEnabled={shadowsEnabled}
        />
      ))}
    </group>
  );
}

function CeilingLight({ intensityScale, light, mode, selected, onClick, showHelper = true, shadowsEnabled = true }) {
  const scaledIntensity = light.intensity * intensityScale;
  if (!light.enabled) {
    return mode === "editor" && showHelper ? <CeilingLightHelper light={light} selected={selected} onClick={onClick} disabled /> : null;
  }
  return (
    <group name={`ceiling-light-${light.id}`}>
      {light.type === CEILING_LIGHT_TYPES.SPOT ? (
        <SpotCeilingLight light={light} scaledIntensity={scaledIntensity} shadowsEnabled={shadowsEnabled} />
      ) : (
        <rectAreaLight
          color={light.color}
          height={light.height}
          intensity={scaledIntensity}
          position={light.position}
          rotation={light.rotation}
          width={light.width}
        />
      )}
      {mode === "editor" && showHelper && <CeilingLightHelper light={light} selected={selected} onClick={onClick} />}
    </group>
  );
}

function SpotCeilingLight({ light, scaledIntensity, shadowsEnabled = true }) {
  const lightRef = useRef(null);
  const targetRef = useRef(null);
  useEffect(() => {
    if (!lightRef.current || !targetRef.current) return;
    lightRef.current.target = targetRef.current;
    targetRef.current.updateMatrixWorld();
  }, [light.target]);
  return (
    <>
      <object3D ref={targetRef} position={light.target} />
      <spotLight
        ref={lightRef}
        angle={light.angle}
        castShadow={shadowsEnabled && light.castShadow}
        color={light.color}
        distance={light.distance}
        intensity={scaledIntensity}
        penumbra={light.penumbra}
        position={light.position}
      />
    </>
  );
}

function CeilingLightHelper({ disabled = false, light, selected, onClick }) {
  const color = disabled ? "#64748b" : light.type === CEILING_LIGHT_TYPES.SPOT ? "#fbbf24" : "#38bdf8";

  const stemGeom = useMemo(() => {
    const target = light.type === CEILING_LIGHT_TYPES.SPOT
      ? light.target
      : [light.position[0], Math.max(0, light.position[1] - 1.2), light.position[2]];
    return makeLineGeometry([light.position, target]);
  }, [light.position, light.target, light.type]);
  useEffect(() => () => { stemGeom.dispose(); }, [stemGeom]);

  const spotConeGeom = useMemo(() => {
    if (light.type !== CEILING_LIGHT_TYPES.SPOT || disabled) return null;
    const [px, py, pz] = light.position;
    const [tx, ty, tz] = light.target;
    const dir = new Vector3(tx - px, ty - py, tz - pz);
    if (dir.length() < 0.001) return null;
    dir.normalize();
    const worldUp = Math.abs(dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const right = new Vector3().crossVectors(dir, worldUp).normalize();
    const perp = new Vector3().crossVectors(right, dir).normalize();
    const dist = light.distance;
    const r = Math.tan(light.angle) * dist;
    const cx = px + dir.x * dist;
    const cy = py + dir.y * dist;
    const cz = pz + dir.z * dist;
    const pts = [
      px, py, pz,  cx + right.x * r, cy + right.y * r, cz + right.z * r,
      px, py, pz,  cx - right.x * r, cy - right.y * r, cz - right.z * r,
      px, py, pz,  cx + perp.x  * r, cy + perp.y  * r, cz + perp.z  * r,
      px, py, pz,  cx - perp.x  * r, cy - perp.y  * r, cz - perp.z  * r,
    ];
    const N = 16;
    for (let i = 0; i < N; i++) {
      const a1 = (i / N) * Math.PI * 2;
      const a2 = ((i + 1) / N) * Math.PI * 2;
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const c2 = Math.cos(a2), s2 = Math.sin(a2);
      pts.push(
        cx + (right.x * c1 + perp.x * s1) * r, cy + (right.y * c1 + perp.y * s1) * r, cz + (right.z * c1 + perp.z * s1) * r,
        cx + (right.x * c2 + perp.x * s2) * r, cy + (right.y * c2 + perp.y * s2) * r, cz + (right.z * c2 + perp.z * s2) * r,
      );
    }
    const geom = new BufferGeometry();
    geom.setAttribute("position", new Float32BufferAttribute(pts, 3));
    return geom;
  }, [light.type, light.position, light.target, light.distance, light.angle, disabled]);
  useEffect(() => () => { spotConeGeom?.dispose(); }, [spotConeGeom]);

  const panelRectGeom = useMemo(() => {
    if (light.type !== CEILING_LIGHT_TYPES.PANEL || disabled) return null;
    const w = light.width / 2;
    const h = light.height / 2;
    const pts = [
      -w, -h, 0,  w, -h, 0,
       w, -h, 0,  w,  h, 0,
       w,  h, 0, -w,  h, 0,
      -w,  h, 0, -w, -h, 0,
    ];
    const geom = new BufferGeometry();
    geom.setAttribute("position", new Float32BufferAttribute(pts, 3));
    return geom;
  }, [light.type, light.width, light.height, disabled]);
  useEffect(() => () => { panelRectGeom?.dispose(); }, [panelRectGeom]);

  return (
    <group name={`ceiling-light-helper-${light.id}`}>
      <lineSegments geometry={stemGeom}>
        <lineBasicMaterial color={color} transparent opacity={selected ? 0.95 : 0.45} />
      </lineSegments>
      {spotConeGeom && (
        <lineSegments geometry={spotConeGeom}>
          <lineBasicMaterial color={color} transparent opacity={selected ? 0.55 : 0.2} />
        </lineSegments>
      )}
      {panelRectGeom && (
        <group position={light.position} rotation={light.rotation}>
          <lineSegments geometry={panelRectGeom}>
            <lineBasicMaterial color={color} transparent opacity={selected ? 0.7 : 0.25} />
          </lineSegments>
        </group>
      )}
      <mesh
        position={light.position}
        onClick={(event) => {
          event.stopPropagation();
          onClick?.(light.id);
        }}
      >
        <sphereGeometry args={[selected ? 0.12 : 0.09, 16, 12]} />
        <meshBasicMaterial color={color} transparent opacity={selected ? 1 : 0.78} />
      </mesh>
      <Html center distanceFactor={8} position={[light.position[0], light.position[1] + 0.18, light.position[2]]}>
        <div className={`v2-light-marker${selected ? " selected" : ""}${disabled ? " is-disabled" : ""}`}>
          {light.type === CEILING_LIGHT_TYPES.SPOT ? "Spot" : "Panel"}
        </div>
      </Html>
    </group>
  );
}

function makeLineGeometry(points) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points.flat(), 3));
  return geometry;
}

function ShowroomEnvironment({ config, showBackground, studioIntensity = DEFAULT_STUDIO_ENVIRONMENT_INTENSITY }) {
  const hdrUrl = config?.hdrPublicUrl;
  if (!hdrUrl || config?.hdrReady === false) return <DefaultStudioEnvironment intensity={studioIntensity} />;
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

// Drawn as a flat ribbon mesh (not a Line) so its width is a real distance in
// meters, not a 1px screen-space line — WebGL caps lineBasicMaterial width at
// 1px on most GPUs/browsers regardless of the `linewidth` prop, which made
// the boundary nearly invisible against the grid.
const VISITOR_BOUNDARY_COLOR = "#fb923c";

function VisitorBoundaryGizmo({ roomConfig }) {
  const { visitorRadius } = getInfiniteStudioConfig(roomConfig);
  const shape = getVisitorShape(roomConfig);
  const thickness = Math.min(0.6, Math.max(0.15, visitorRadius * 0.015));
  const material = (
    <meshBasicMaterial color={VISITOR_BOUNDARY_COLOR} transparent opacity={0.85} depthWrite={false} side={DoubleSide} />
  );
  if (shape === "circle") {
    return (
      <mesh name="visitor-boundary" rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <ringGeometry args={[Math.max(0.01, visitorRadius - thickness), visitorRadius + thickness, 96]} />
        {material}
      </mesh>
    );
  }
  const side = visitorRadius * 2;
  const stripArgs = [side + thickness * 2, thickness * 2];
  return (
    <group name="visitor-boundary" position={[0, 0.01, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -visitorRadius]}>
        <planeGeometry args={stripArgs} />
        {material}
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, visitorRadius]}>
        <planeGeometry args={stripArgs} />
        {material}
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[-visitorRadius, 0, 0]}>
        <planeGeometry args={stripArgs} />
        {material}
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[visitorRadius, 0, 0]}>
        <planeGeometry args={stripArgs} />
        {material}
      </mesh>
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
