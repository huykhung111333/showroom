import { Component, Suspense, useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { TransformControls, useGLTF } from "@react-three/drei";
import { Box3, CanvasTexture, Vector3 } from "three";
import { createMeshSurfaceAnchor, selectFrontFacingHit } from "../../canvas/hotspotAnchors";
import { enableModelShadows } from "../../canvas/modelShadows";
import { ProductEnvironment } from "../../canvas/ProductEnvironment";
import { ProductLightingRig } from "../../canvas/ProductLightingRig";
import { ProductExperienceRoom } from "../../canvas/ProductExperienceRoom";
import { HotspotPlacer } from "./HotspotPlacer";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import {
  applyMaterialTargetHighlight,
  applyVariantOverrides,
  collectModelMaterialOptions,
  disposeVariantMaterials,
  prepareVariantMaterials,
} from "../../canvas/variantMaterials";
import {
  resolveHdrBackgroundBlurriness,
  resolveSolidBackgroundColor,
  shouldShowProductFloor,
  shouldShowProductGrid,
  shouldShowHdrBackground,
  shouldUseShowcaseFallbackBackground,
} from "../../viewer/environmentDisplay";
import { isSolidProductBackground } from "../../../../shared/productBackgroundConfig.js";
import { transformProductFrame } from "../../canvas/productExperienceTransform";
import { useProductExperienceGrounding } from "../../canvas/useProductExperienceGrounding";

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

function ProductModel({
  activeColor, activeMaterial, onModelReady, onTransformCommit, onTransformDragging,
  productTransform, roomCollisionRoot, selectedMaterialTargetName, showTransformGizmo, transformTool, url,
}) {
  const { scene } = useGLTF(url);
  const { camera } = useThree();
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const movingHotspotLocalId = useProductEditorStore((s) => s.movingHotspotLocalId);
  const addHotspot = useProductEditorStore((s) => s.addHotspot);
  const repositionHotspot = useProductEditorStore((s) => s.repositionHotspot);
  const setSelectedMaterialTarget = useProductEditorStore((s) => s.setSelectedMaterialTarget);
  const cloned = useMemo(() => {
    const next = scene.clone(true);
    prepareVariantMaterials(next);
    enableModelShadows(next);
    return next;
  }, [scene]);

  // Dispose this clone's variant materials on model swap / unmount; shared GLTF
  // geometry and textures are left intact for the drei cache.
  useEffect(() => () => disposeVariantMaterials(cloned), [cloned]);

  useEffect(() => {
    applyVariantOverrides(cloned, { color: activeColor, material: activeMaterial });
    applyMaterialTargetHighlight(cloned, selectedMaterialTargetName);
  }, [cloned, activeColor, activeMaterial, selectedMaterialTargetName]);

  function handleSurfaceClick(event) {
    if (editorMode === "variants") {
      const materials = Array.isArray(event.object?.material)
        ? event.object.material
        : [event.object?.material].filter(Boolean);
      const materialName = materials.find((material) => material?.name)?.name ?? null;
      if (materialName) {
        event.stopPropagation();
        setSelectedMaterialTarget(materialName);
      }
      return;
    }
    if (editorMode !== "hotspot") return;
    const isMoving = Boolean(movingHotspotLocalId);
    const isPlacing = placementMode === "surface";
    if (!isMoving && !isPlacing) return;
    event.stopPropagation();
    // Prefer the nearest camera-facing surface so hotspots never land on an
    // interior/back face of hollow models. If the ray only reaches back faces,
    // ignore the click rather than placing a hotspot "inside" the model.
    const hit = selectFrontFacingHit(event.intersections, camera);
    const point = hit?.point;
    if (!point) return;
    const normal = hit.face?.normal?.clone?.();
    if (normal && hit.object?.matrixWorld) normal.transformDirection(hit.object.matrixWorld);
    const materials = Array.isArray(hit.object?.material)
      ? hit.object.material
      : [hit.object?.material].filter(Boolean);
    const materialName = materials[0]?.name ?? null;
    const pointArray = [point.x, point.y, point.z];
    const normalArray = normal ? [normal.x, normal.y, normal.z] : [0, 1, 0];
    const placement = {
      x: point.x,
      y: point.y,
      z: point.z,
      normal: normalArray,
      anchorMode: "surface",
      anchor: createMeshSurfaceAnchor({
        faceIndex: hit.faceIndex,
        materialName,
        normal: normalArray,
        object: hit.object,
        point: pointArray,
      }),
      objectName: hit.object?.name ?? null,
      materialName,
    };
    if (isMoving) repositionHotspot(movingHotspotLocalId, placement);
    else addHotspot(placement);
  }

  const { frame, offset, scale } = useMemo(() => {
    const box = new Box3().setFromObject(cloned);
    const size = new Vector3();
    const center = new Vector3();
    box.getSize(size);
    box.getCenter(center);
    const largest = Math.max(size.x, size.y, size.z, 0.001);
    const s = 2 / largest;
    const scaledSize = [size.x * s, size.y * s, size.z * s];
    return {
      frame: {
        center: [0, scaledSize[1] / 2, 0],
        size: scaledSize,
      },
      scale: s,
      offset: [-center.x * s, -box.min.y * s, -center.z * s],
    };
  }, [cloned]);

  const materialOptions = useMemo(() => collectModelMaterialOptions(cloned), [cloned]);

  const productGroupRef = useRef(null);
  const { groundingOffsetY, position, transform } = useProductExperienceGrounding({
    productGroupRef,
    productTransform,
    roomRoot: roomCollisionRoot,
  });
  const renderedTransform = useMemo(() => ({ ...transform, position }), [position, transform]);

  useEffect(() => {
    onModelReady?.({ frame: transformProductFrame(frame, renderedTransform), materialOptions, url });
  }, [frame, materialOptions, onModelReady, renderedTransform, url]);

  const productGroup = (
    <group ref={productGroupRef} position={position} rotation={transform.rotation} scale={transform.scale}>
      <group position={offset} scale={[scale, scale, scale]} onClick={handleSurfaceClick}>
        <primitive object={cloned} />
      </group>
    </group>
  );

  // TransformControls must never intercept the surface clicks used by the
  // Hotspot and Variants editors. Both Experience workspaces that expose
  // placement tools must mount the same gizmo.
  const canEditExperienceTransform = ["settings", "view"].includes(editorMode);
  if (!showTransformGizmo || !canEditExperienceTransform) return productGroup;
  return (
    <ExperienceTransformGizmo
      groundingMode={transform.groundingMode}
      groundingOffsetY={groundingOffsetY}
      onCommit={onTransformCommit}
      onDragging={onTransformDragging}
      tool={transformTool}
    >
      {productGroup}
    </ExperienceTransformGizmo>
  );
}

function ExperienceTransformGizmo({ children, groundingMode, groundingOffsetY, onCommit, onDragging, tool }) {
  const controlsRef = useRef(null);
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return undefined;
    const handleDragging = (event) => onDragging?.(event.value === true);
    const handleMouseUp = () => {
      const object = controls.object;
      if (!object) return;
      onCommit?.({
        groundingMode,
        position: [object.position.x, object.position.y - groundingOffsetY, object.position.z],
        rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
        scale: object.scale.toArray(),
      });
    };
    controls.addEventListener("dragging-changed", handleDragging);
    controls.addEventListener("mouseUp", handleMouseUp);
    return () => {
      controls.removeEventListener("dragging-changed", handleDragging);
      controls.removeEventListener("mouseUp", handleMouseUp);
    };
  }, [groundingMode, groundingOffsetY, onCommit, onDragging]);
  return <TransformControls ref={controlsRef} mode={tool}>{children}</TransformControls>;
}

function ModelFallback() {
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

export function EditorScene({
  activeColor, activeMaterial, modelUrl, draftConfig, environmentRetryToken = 0, environmentTimedOut = false,
  modelRetryToken = 0, modelTimedOut = false, roomRetryToken = 0, roomTimedOut = false, selectedMaterialTargetName, viewMode,
  onEnvironmentError, onEnvironmentReady, onModelError, onModelReady, onRoomCollisionRoot, onRoomError, onRoomReady,
  onTransformCommit, onTransformDragging, qualityProfile, lightingTarget, roomCollisionRoot, transformTool,
}) {
  const floor = draftConfig?.floorConfig ?? {};
  const lighting = draftConfig?.lightingConfig ?? {};
  const experienceConfig = draftConfig?.experienceConfig ?? null;
  const environmentConfig = draftConfig?.environmentConfig ?? null;
  const backgroundConfig = draftConfig?.backgroundConfig ?? null;

  const isExperience = viewMode === "experience";
  const solidBackground = isSolidProductBackground(backgroundConfig, viewMode);
  const showHdrBackground = !isExperience && shouldShowHdrBackground(environmentConfig, viewMode, backgroundConfig);
  const showFallbackBackground = !isExperience && shouldUseShowcaseFallbackBackground(environmentConfig, viewMode, backgroundConfig);
  const backgroundBlurriness = resolveHdrBackgroundBlurriness(environmentConfig);
  const showFloor = shouldShowProductFloor(floor, viewMode, backgroundConfig);
  const showGrid = shouldShowProductGrid(floor, viewMode, backgroundConfig);

  return (
    <>
      {solidBackground && <color attach="background" args={[resolveSolidBackgroundColor(backgroundConfig, viewMode)]} />}
      <ProductLightingRig lightingConfig={lighting} qualityProfile={qualityProfile} target={lightingTarget} />

      {/* Environment */}
      <ProductEnvironment
        background={showHdrBackground}
        backgroundBlurriness={backgroundBlurriness}
        config={environmentConfig}
        onError={onEnvironmentError}
        onReady={onEnvironmentReady}
        resolution={qualityProfile?.environmentResolution}
        retryToken={environmentRetryToken}
        timedOut={environmentTimedOut}
      />
      {showFallbackBackground && <ShowcaseBackground />}
      {isExperience && <ProductExperienceRoom
        onCollisionRoot={onRoomCollisionRoot}
        onError={onRoomError}
        onReady={onRoomReady}
        retryToken={roomRetryToken}
        timedOut={roomTimedOut}
        url={experienceConfig?.roomUrl}
      />}

      {/* Floor grid */}
      {showGrid && (
        <gridHelper args={[20, 40, "#2d3748", "#1e2533"]} position={[0, 0.001, 0]} />
      )}

      {/* Floor plane for shadows */}
      {showFloor && (
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
          <planeGeometry args={[20, 20]} />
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
      {/* Model: a resource the lifecycle controller marked timed_out stops
          driving this suspending subtree entirely (A5) instead of waiting on
          React Suspense, which has no notion of "give up after N seconds". */}
      {modelUrl && !modelTimedOut && (
        <ModelErrorBoundary key={`${modelUrl}:${modelRetryToken}`} url={modelUrl} onError={onModelError}>
          <Suspense fallback={<ModelFallback />}>
            <ProductModel
              activeColor={activeColor}
              activeMaterial={activeMaterial}
              onModelReady={onModelReady}
              onTransformCommit={onTransformCommit}
              onTransformDragging={onTransformDragging}
              productTransform={experienceConfig?.productTransform}
              roomCollisionRoot={roomCollisionRoot}
              selectedMaterialTargetName={selectedMaterialTargetName}
              showTransformGizmo={isExperience && Boolean(experienceConfig?.roomUrl)}
              transformTool={transformTool}
              url={modelUrl}
            />
          </Suspense>
        </ModelErrorBoundary>
      )}

      {(!modelUrl || modelTimedOut) && <ModelFallback />}

      {/* Hotspot placer + markers (always rendered so markers show in all modes) */}
      <HotspotPlacer frameInterval={qualityProfile?.hotspotFrameInterval} />
    </>
  );
}
