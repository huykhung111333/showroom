import { Sky } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, BackSide, DoubleSide } from "three";
import { resolveExteriorSunPosition } from "./sunDirection";
import { resolveExteriorVisuals } from "./windowExteriorConfig";

const noopRaycast = () => null;
const CITY_BUILDINGS = Object.freeze([
  [-32, -46, 8, 14], [-15, -54, 11, 22], [4, -50, 7, 12], [19, -55, 12, 30],
  [37, -43, 9, 18], [49, -22, 10, 26], [54, 3, 8, 15], [42, 24, 12, 20],
  [20, 45, 9, 27], [-2, 53, 13, 18], [-24, 47, 10, 23], [-47, 29, 8, 16],
  [-55, 2, 12, 24], [-48, -25, 7, 13],
]);
const TREE_POSITIONS = Object.freeze([
  [-46, -37, 5], [-25, -53, 7], [-2, -56, 6], [24, -50, 8], [48, -31, 5],
  [56, -3, 8], [43, 28, 6], [20, 50, 7], [-8, 55, 5], [-36, 42, 9], [-55, 17, 6],
]);

function AnimatedExteriorGroup({ animate, children, motion, speed }) {
  const group = useRef();
  useFrame((state, delta) => {
    if (!animate || !group.current || motion === "still" || speed <= 0) return;
    const multiplier = motion === "lively" ? 1.8 : 0.6;
    group.current.rotation.y += delta * speed * multiplier * 0.018;
    // The editor uses demand rendering. Keep requesting only the frames a
    // selected dynamic exterior needs instead of making every room continuous.
    state.invalidate();
  });
  return <group ref={group}>{children}</group>;
}

function CityHorizon({ visuals }) {
  return (
    <>
      <mesh raycast={noopRaycast} position={[0, visuals.horizon - 0.8, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[92, 64]} />
        <meshBasicMaterial color={visuals.background} side={DoubleSide} depthWrite={false} />
      </mesh>
      {CITY_BUILDINGS.map(([x, z, width, height], index) => (
        <mesh key={`${x}-${z}`} raycast={noopRaycast} position={[x, visuals.horizon + height / 2 - 1, z]}>
          <boxGeometry args={[width, height, 4 + (index % 3) * 2]} />
          <meshBasicMaterial color={index % 2 ? visuals.foreground : visuals.background} />
        </mesh>
      ))}
      {visuals.timeOfDay === "night" && CITY_BUILDINGS.filter((_, index) => index % 2 === 0).map(([x, z, width, height]) => (
        <mesh key={`light-${x}-${z}`} raycast={noopRaycast} position={[x, visuals.horizon + height * 0.62 - 1, z - 2.1]}>
          <planeGeometry args={[Math.max(1, width * 0.45), Math.max(1, height * 0.12)]} />
          <meshBasicMaterial color={visuals.accent} transparent opacity={0.8} blending={AdditiveBlending} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}

function GardenHorizon({ visuals }) {
  return (
    <>
      <mesh raycast={noopRaycast} position={[0, visuals.horizon - 1.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[92, 64]} />
        <meshBasicMaterial color={visuals.background} side={DoubleSide} depthWrite={false} />
      </mesh>
      {TREE_POSITIONS.map(([x, z, scale], index) => (
        <group key={`${x}-${z}`} position={[x, visuals.horizon - 1, z]} scale={scale}>
          <mesh raycast={noopRaycast} position={[0, 1.1, 0]}>
            <cylinderGeometry args={[0.11, 0.16, 2.2, 6]} />
            <meshBasicMaterial color="#62483a" />
          </mesh>
          <mesh raycast={noopRaycast} position={[0, 2.7, 0]}>
            <coneGeometry args={[0.8, 2.2, 8]} />
            <meshBasicMaterial color={index % 2 ? visuals.foreground : visuals.accent} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function CoastHorizon({ visuals }) {
  return (
    <>
      <mesh raycast={noopRaycast} position={[0, visuals.horizon - 1.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[92, 64]} />
        <meshBasicMaterial color={visuals.background} side={DoubleSide} depthWrite={false} />
      </mesh>
      <mesh raycast={noopRaycast} position={[0, visuals.horizon - 0.45, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[74, 64]} />
        <meshBasicMaterial color={visuals.foreground} side={DoubleSide} depthWrite={false} />
      </mesh>
      <mesh raycast={noopRaycast} position={[0, visuals.horizon + 0.4, -58]}>
        <planeGeometry args={[120, 1.1]} />
        <meshBasicMaterial color={visuals.accent} transparent opacity={0.55} depthWrite={false} />
      </mesh>
    </>
  );
}

function ExteriorClouds({ visuals }) {
  const clouds = useMemo(() => [
    [-32, 18, -48, 13], [5, 22, -58, 15], [36, 17, -45, 11], [-42, 15, 17, 9], [47, 20, 20, 14],
  ], []);
  return clouds.map(([x, y, z, scale], index) => (
    <mesh key={`${x}-${z}`} raycast={noopRaycast} position={[x, y + visuals.horizon, z]} scale={[scale, scale * 0.24, scale * 0.45]}>
      <sphereGeometry args={[1, 12, 8]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={visuals.cloudOpacity * (index % 2 ? 0.75 : 1)} depthWrite={false} />
    </mesh>
  ));
}

export function WindowExterior({ animate = true, config, lightingConfig }) {
  const visuals = useMemo(() => resolveExteriorVisuals(config), [config]);
  const sunPosition = useMemo(
    () => resolveExteriorSunPosition(lightingConfig, visuals.sun),
    [lightingConfig, visuals.sun],
  );
  if (!visuals.enabled) return null;

  const horizon = visuals.preset === "city"
    ? <CityHorizon visuals={visuals} />
    : visuals.preset === "garden"
      ? <GardenHorizon visuals={visuals} />
      : <CoastHorizon visuals={visuals} />;

  return (
    <group name="window-exterior" rotation={[0, (visuals.rotation * Math.PI) / 180, 0]}>
      <Sky distance={450000} sunPosition={sunPosition} inclination={0.35} azimuth={0.2} raycast={noopRaycast} />
      <AnimatedExteriorGroup animate={animate} motion={visuals.motion} speed={visuals.motionSpeed}>
        {horizon}
        <ExteriorClouds visuals={visuals} />
      </AnimatedExteriorGroup>
      <mesh raycast={noopRaycast} position={[0, visuals.horizon + 28, 0]}>
        <cylinderGeometry args={[96, 96, 60, 64, 1, true]} />
        <meshBasicMaterial color={visuals.sky} side={BackSide} transparent opacity={0.08} depthWrite={false} />
      </mesh>
    </group>
  );
}
