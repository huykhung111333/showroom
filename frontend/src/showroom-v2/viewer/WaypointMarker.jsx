import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdditiveBlending, CanvasTexture, DoubleSide, Raycaster, Vector3 } from "three";
import { useShowroomV2ViewerStore } from "../../stores/showroomV2ViewerStore";
import { computeMarkerOpacity, normalizeNavigationConfig, shouldHideForOcclusion, shouldRenderMarkerGlow, WAYPOINT_MARKER_SHAPES } from "../waypointNavigation";
import { waypointPointerTarget } from "../viewerPointerIntent";

const IDLE_PULSE_SPEED = 1.6;
const IDLE_HALO_SIZE = 0.85;
const HOVER_HALO_SIZE = 1.2;
const IDLE_CORE_SCALE = 1;
const HOVER_CORE_SCALE = 1.3;
// Fixed, not admin-configurable — this is what makes the entry point
// recognizable regardless of the chosen marker color/shape.
const ENTRY_ACCENT_COLOR = "#ffffff";

// Lazily-built, shared across every marker instance — same radial-gradient-via-
// canvas technique already used for the viewer's background (ShowcaseBackground
// in ProductViewerScene.jsx). There is no bloom/postprocessing pipeline in this
// app, so this additive sprite is what stands in for a glow halo. The gradient
// itself is neutral white so <spriteMaterial color> can tint it to any marker
// color by multiplication — baking a fixed color into the texture would muddy
// any color other than the one baked in.
let sharedGlowTexture = null;
function getGlowTexture() {
  if (sharedGlowTexture) return sharedGlowTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(255,255,255,0.85)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  sharedGlowTexture = new CanvasTexture(canvas);
  return sharedGlowTexture;
}

export function WaypointMarker({ navigation, onClick, pointerIntent, waypoint }) {
  const config = normalizeNavigationConfig(navigation);
  const markerColor = config.markerColor || "#facc15";
  const markerScale = Math.min(2, Math.max(0.5, Number(config.markerScale ?? 1)));
  const markerOpacity = Math.min(1, Math.max(0.1, Number(config.markerOpacity ?? 0.9)));
  const glowIntensity = Math.min(1, Math.max(0, Number(config.markerGlowIntensity ?? 0.45)));
  const pulseIntensity = Math.min(0.3, Math.max(0, Number(config.markerPulseIntensity ?? 0.08)));
  const lightMultiplier = Math.max(0, Number(config.markerLightIntensity ?? 1));
  const renderGlow = shouldRenderMarkerGlow(config);
  const { camera, scene } = useThree();
  const groupRef = useRef(null);
  const glowRef = useRef(null);
  const glowMaterialRef = useRef(null);
  const coreRef = useRef(null);
  const coreMaterialRef = useRef(null);
  const entryRingMaterialRef = useRef(null);
  const lightRef = useRef(null);
  const raycasterRef = useRef(new Raycaster());
  const direction = useMemo(() => new Vector3(), []);
  const glowTexture = useMemo(() => getGlowTexture(), []);
  const [visible, setVisible] = useState(true);
  const [hovered, setHovered] = useState(false);
  const setHoveredWaypoint = useShowroomV2ViewerStore((state) => state.setHoveredWaypoint);

  // Belt-and-suspenders: a click starts the transition, which unmounts every
  // marker (including this hovered one) before a pointerout event can ever
  // fire, so without this the cursor would stay "pointer" (and the corner
  // hint would stay stuck showing this waypoint's name) through the walk.
  useEffect(() => () => {
    document.body.style.cursor = "";
    setHoveredWaypoint(null);
  }, [setHoveredWaypoint]);

  useFrame((state) => {
    const position = groupRef.current?.position;
    if (!position) return;
    const distance = camera.position.distanceTo(position);
    const opacity = computeMarkerOpacity(distance, config);

    let occluded = false;
    if (config.markerOcclusionBehavior === "hide_when_occluded" && opacity > 0) {
      direction.copy(position).sub(camera.position).normalize();
      const raycaster = raycasterRef.current;
      raycaster.set(camera.position, direction);
      // THREE.Sprite.raycast() throws unless raycaster.camera is set (it needs
      // the camera to compute the sprite's billboard orientation) — without
      // this, hitting any marker's glow sprite crashes the whole render loop.
      raycaster.camera = camera;
      // Glow sprites and hit-target spheres (userData.waypointMarker, see
      // PlacementHitProxy's rayAlsoHitsWaypointMarker for the same tag) are
      // not real scene geometry and must not count as "blocking" the view.
      const hit = raycaster.intersectObjects(scene.children, true)
        .find((candidate) => candidate.object.type !== "Sprite" && !candidate.object.userData?.waypointMarker);
      occluded = shouldHideForOcclusion(distance, hit?.distance ?? null, config.markerOcclusionBehavior);
    }

    const nextVisible = opacity > 0 && !occluded;
    setVisible((current) => (current === nextVisible ? current : nextVisible));

    // Idle: a slow, low-amplitude "breathing" glow so the marker reads as
    // interactive at a glance. Hovered: hold at full brightness instead of
    // continuing to pulse, so hover reads as a distinct, decisive state.
    const idlePulse = 1 - pulseIntensity * 0.5 + pulseIntensity * 0.5 * Math.sin(state.clock.elapsedTime * IDLE_PULSE_SPEED);
    const glow = hovered ? 1 : idlePulse;

    if (coreMaterialRef.current) coreMaterialRef.current.opacity = markerOpacity * opacity * glow;
    if (coreRef.current) coreRef.current.scale.setScalar(markerScale * (hovered ? HOVER_CORE_SCALE : IDLE_CORE_SCALE));
    if (glowMaterialRef.current) glowMaterialRef.current.opacity = markerOpacity * glowIntensity * opacity * (hovered ? 1 : 0.7 + 0.3 * idlePulse);
    if (glowRef.current) {
      const haloSize = markerScale * (hovered ? HOVER_HALO_SIZE : IDLE_HALO_SIZE) * (hovered ? 1 : 0.92 + 0.08 * idlePulse);
      glowRef.current.scale.set(haloSize, haloSize, 1);
    }
    if (entryRingMaterialRef.current) entryRingMaterialRef.current.opacity = markerOpacity * opacity * 0.7;
    if (lightRef.current) lightRef.current.intensity = lightMultiplier * opacity * (hovered ? 1.1 : 0.5 + 0.4 * idlePulse);
  });

  return (
    <group
      ref={groupRef}
      name={`viewer-waypoint-${waypoint.id}`}
      position={[waypoint.position[0], waypoint.position[1], waypoint.position[2]]}
      visible={visible}
      onPointerDown={(event) => {
        pointerIntent?.setDownTarget(event.pointerId, waypointPointerTarget(waypoint.id));
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (pointerIntent?.consumeActivation(waypointPointerTarget(waypoint.id))) onClick(waypoint.id);
      }}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
        setHoveredWaypoint({
          label: config.markerLabelsEnabled !== false ? waypoint.label : null,
          isEntry: Boolean(waypoint.isEntry),
        });
      }}
      onPointerOut={(event) => {
        event.stopPropagation();
        setHovered(false);
        document.body.style.cursor = "";
        setHoveredWaypoint(null);
      }}
    >
      {/* Invisible, generously-sized click target — the visible glow/core are
          too small to hit reliably from a normal viewing distance.
          userData.waypointMarker lets nearby PlacementHitProxy boxes detect
          this marker in their ray and yield the click to it instead of
          consuming it (see rayAlsoHitsWaypointMarker in ShowroomV2Scene.jsx). */}
      <mesh visible={false} position={[0, 0.18, 0]} userData={{ waypointMarker: true }}>
        <sphereGeometry args={[0.4, 8, 6]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      {waypoint.isEntry && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[0.28, 0.34, 40]} />
          <meshBasicMaterial ref={entryRingMaterialRef} color={ENTRY_ACCENT_COLOR} transparent opacity={0.85} depthWrite={false} toneMapped={false} side={DoubleSide} />
        </mesh>
      )}
      {renderGlow && glowIntensity > 0 && (
        <sprite ref={glowRef} position={[0, 0.2, 0]}>
          <spriteMaterial
            ref={glowMaterialRef}
            map={glowTexture}
            color={markerColor}
            transparent
            opacity={0.7}
            depthWrite={false}
            blending={AdditiveBlending}
            toneMapped={false}
          />
        </sprite>
      )}
      {config.markerShape === WAYPOINT_MARKER_SHAPES.RING ? (
        <mesh ref={coreRef} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.1, 0.16, 32]} />
          <meshBasicMaterial ref={coreMaterialRef} color={markerColor} transparent toneMapped={false} side={DoubleSide} />
        </mesh>
      ) : config.markerShape === WAYPOINT_MARKER_SHAPES.DIAMOND ? (
        <mesh ref={coreRef} position={[0, 0.2, 0]}>
          <octahedronGeometry args={[0.12, 0]} />
          <meshBasicMaterial ref={coreMaterialRef} color={markerColor} transparent toneMapped={false} />
        </mesh>
      ) : (
        <mesh ref={coreRef} position={[0, 0.2, 0]}>
          <sphereGeometry args={[0.09, 16, 12]} />
          <meshBasicMaterial ref={coreMaterialRef} color={markerColor} transparent toneMapped={false} />
        </mesh>
      )}
      {lightMultiplier > 0 && (
        <pointLight ref={lightRef} color={markerColor} intensity={0.6} distance={1.5} position={[0, 0.3, 0]} />
      )}
    </group>
  );
}
