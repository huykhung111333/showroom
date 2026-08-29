import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Raycaster, Vector3 } from "three";
import { deriveExperienceRotationLimits, normalizeExperienceCameraSafety, resolveInitialExperienceCameraCollision } from "./experienceCameraSafety";
import { findRoomHit } from "./roomCollisionRaycast";

/* eslint-disable react-hooks/immutability -- OrbitControls exposes mutable Three.js limits by design. */

// Room meshes deliberately disable their instance raycast handlers so they do
// not steal product/hotspot pointer events. This guard invokes Mesh's native
// raycast only for its private camera query.
export function ExperienceCameraGuard({ enabled, onAnalysis, productFrame, qualityProfile, roomRoot, safety }) {
  const { camera, controls } = useThree();
  const raycaster = useMemo(() => new Raycaster(), []);
  const target = useMemo(() => new Vector3(), []);
  const direction = useMemo(() => new Vector3(), []);
  const lastCheckRef = useRef(0);
  const lastAnalysisRef = useRef(null);
  const previousLimitsRef = useRef(null);
  const normalized = normalizeExperienceCameraSafety(safety);
  const { leftDegrees, maxPolarDegrees, minPolarDegrees, rightDegrees } = normalized.custom;

  useLayoutEffect(() => {
    if (!controls) return undefined;
    previousLimitsRef.current = {
      minAzimuth: controls.minAzimuthAngle, maxAzimuth: controls.maxAzimuthAngle,
      minPolar: controls.minPolarAngle, maxPolar: controls.maxPolarAngle,
    };
    if (!enabled || !roomRoot) {
      clearCollisionZoomLimit(controls);
      reportAnalysis(lastAnalysisRef, onAnalysis, "idle");
      return () => restoreLimits(controls, previousLimitsRef.current);
    }
    if (normalized.rotationMode === "custom") {
      const limits = deriveExperienceRotationLimits({
        mode: "custom",
        homeAzimuth: controls.getAzimuthalAngle(),
        custom: { leftDegrees, rightDegrees, minPolarDegrees, maxPolarDegrees },
      });
      controls.minAzimuthAngle = limits.minAzimuth;
      controls.maxAzimuthAngle = limits.maxAzimuth;
      controls.minPolarAngle = limits.minPolar;
      controls.maxPolarAngle = limits.maxPolar;
      reportAnalysis(lastAnalysisRef, onAnalysis, "custom");
    } else if (normalized.rotationMode === "auto") {
      target.fromArray(productFrame?.center ?? controls.target.toArray());
      const home = controls.getAzimuthalAngle();
      const probe = Math.max(controls.minDistance ?? 0.5, Math.min(controls.maxDistance ?? 8, productRadius(productFrame) * 3));
      const samples = Array.from({ length: 36 }, (_, index) => {
        const angle = -Math.PI + index * Math.PI / 18;
        direction.set(Math.sin(angle), 0, Math.cos(angle));
        const hit = findRoomHit(roomRoot, raycaster, target, direction, probe);
        return { angle, safe: !hit || hit.distance > probe + clearance(productFrame) };
      });
      direction.set(Math.sin(home), 0, Math.cos(home));
      const homeHit = findRoomHit(roomRoot, raycaster, target, direction, probe);
      samples.push({ angle: home, safe: !homeHit || homeHit.distance > probe + clearance(productFrame) });
      const limits = deriveExperienceRotationLimits({ mode: "auto", homeAzimuth: home, samples });
      if (limits) {
        controls.minAzimuthAngle = limits.minAzimuth;
        controls.maxAzimuthAngle = limits.maxAzimuth;
      }
      reportAnalysis(lastAnalysisRef, onAnalysis, samples.some((sample) => sample.safe) ? (limits ? "constrained" : "ready") : "warning");
    } else {
      reportAnalysis(lastAnalysisRef, onAnalysis, "ready");
    }
    // The controller is the sole camera writer. The guard publishes limits
    // before its next track frame instead of moving camera.position itself.
    publishRoomCollisionLimit({ camera, controls, direction, productFrame, raycaster, roomRoot, target });
    return () => {
      clearCollisionZoomLimit(controls);
      restoreLimits(controls, previousLimitsRef.current);
      reportAnalysis(lastAnalysisRef, onAnalysis, "idle");
    };
  }, [
    controls,
    enabled,
    normalized.rotationMode,
    leftDegrees,
    rightDegrees,
    minPolarDegrees,
    maxPolarDegrees,
    onAnalysis,
    productFrame,
    raycaster,
    roomRoot,
    target,
    direction,
    camera,
  ]);

  useFrame((state) => {
    if (!enabled || !roomRoot || !controls) return;
    const now = state.clock.elapsedTime * 1000;
    if (now - lastCheckRef.current < collisionInterval(qualityProfile)) return;
    lastCheckRef.current = now;
    publishRoomCollisionLimit({ camera, controls, direction, productFrame, raycaster, roomRoot, target });
  });
  return null;
}

function publishRoomCollisionLimit({ camera, controls, direction, productFrame, raycaster, roomRoot, target }) {
  target.fromArray(productFrame?.center ?? controls.target.toArray());
  const desiredDistance = camera.position.distanceTo(target);
  if (!Number.isFinite(desiredDistance) || desiredDistance <= 0.001) return;
  direction.copy(camera.position).sub(target).normalize();
  // Probe through the configured zoom range, not only to the current camera
  // position. Otherwise the wall lies just beyond the clearance gap and the
  // cap disappears for a frame, allowing wheel zoom to oscillate at max out.
  const probeDistance = Math.max(desiredDistance, controls.maxDistance ?? desiredDistance);
  const hit = findRoomHit(roomRoot, raycaster, target, direction, probeDistance);
  const collision = resolveInitialExperienceCameraCollision({
    desiredDistance,
    hitDistance: hit?.distance ?? null,
    probeDistance,
    productRadius: productRadius(productFrame),
  });
  setCollisionZoomLimit(controls, collision.maxDistance);
}

function productRadius(frame) { return Math.max(0.5, Math.hypot(...(frame?.size ?? [1, 1, 1])) / 2); }
function clearance(frame) { return Math.max(0.08, Math.min(0.35, productRadius(frame) * 0.08)); }
function restoreLimits(controls, previous) { if (previous) Object.assign(controls, { minAzimuthAngle: previous.minAzimuth, maxAzimuthAngle: previous.maxAzimuth, minPolarAngle: previous.minPolar, maxPolarAngle: previous.maxPolar }); }
function collisionInterval(profile) {
  if (profile === "low") return 100;
  if (profile === "medium") return 66;
  return 33;
}
function reportAnalysis(ref, callback, status) {
  if (ref.current === status) return;
  ref.current = status;
  callback?.(status);
}
function setCollisionZoomLimit(controls, distance) {
  if (!controls) return;
  controls.userData ??= {};
  if (Number.isFinite(distance) && distance > 0) controls.userData.experienceCameraMaxDistance = distance;
  else delete controls.userData.experienceCameraMaxDistance;
}
function clearCollisionZoomLimit(controls) {
  if (controls?.userData) delete controls.userData.experienceCameraMaxDistance;
}
