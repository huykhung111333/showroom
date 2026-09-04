import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import { resolveIntroConfig } from "../canvas/introPresets";
import { resolveEasing } from "../canvas/hotspotTransitions";
import { sampleOrbitTrack } from "./cameraTrack";
import { createCameraMotionRuntime, resolveCameraMotionMaxDistance } from "./cameraMotionRuntime";
import { createIntroPlaybackGate } from "./introPlaybackGate";
import { recordProduct3dEvent } from "../monitoring";

const ZOOM_LERP = 0.08;
const ZOOM_SENSITIVITY = 0.0012;
const MAX_FRAME_DELTA = 1 / 20;

export function CameraMotionController({
  focusRequest,
  homeKey,
  homePose,
  introConfig,
  introReady = true,
  introRequestKey,
  onCommit,
  onFocusComplete,
  onUserInteractionStart,
  resetKey,
}) {
  const { camera, controls, gl } = useThree();
  const [runtime] = useState(createCameraMotionRuntime);
  const [introGate] = useState(createIntroPlaybackGate);
  const frameRef = useRef({ elapsedMs: 0, delayMs: 0 });
  const targetRadiusRef = useRef(null);
  const lastPointerTypeRef = useRef("pointer");
  const initialResetKeyRef = useRef(resetKey);
  const onCommitRef = useRef(onCommit);
  const onFocusCompleteRef = useRef(onFocusComplete);
  const onUserInteractionStartRef = useRef(onUserInteractionStart);
  const scratchDirectionRef = useRef(new Vector3());
  const trackStartedAtRef = useRef(0);

  useEffect(() => { onCommitRef.current = onCommit; }, [onCommit]);
  useEffect(() => { onFocusCompleteRef.current = onFocusComplete; }, [onFocusComplete]);
  useEffect(() => { onUserInteractionStartRef.current = onUserInteractionStart; }, [onUserInteractionStart]);

  function commitPose() {
    onCommitRef.current?.({
      position: camera.position.toArray().map(roundPose),
      target: controls?.target?.toArray().map(roundPose) ?? [0, 0, 0],
    });
  }

  function applyPose(pose) {
    if (!pose?.position || !pose?.target) return;
    camera.position.fromArray(pose.position);
    controls?.target?.fromArray(pose.target);
    controls?.update?.();
    if (!controls?.target) camera.lookAt(new Vector3(...pose.target));
  }

  function startTrack(track) {
    const previous = runtime.getTransitionState().track;
    if (previous) recordMotion(previous, "cancelled", "replaced");
    const next = track.kind === "reset" ? runtime.reset(track) : runtime.start(track);
    if (next.requestId !== track.requestId) return false;
    frameRef.current = { elapsedMs: 0, delayMs: track.delayMs ?? 0 };
    targetRadiusRef.current = null;
    if (controls) controls.enabled = false;
    trackStartedAtRef.current = performance.now();
    return true;
  }

  function recordMotion(track, result, reason) {
    recordProduct3dEvent("product3d.camera_motion", {
      kind: track?.kind,
      reason,
      request_id: track?.requestId,
      result,
    }, trackStartedAtRef.current ? performance.now() - trackStartedAtRef.current : null);
  }

  useEffect(() => {
    if (!homePose?.position || !homePose?.target) return;
    const activeTrack = runtime.getTransitionState().track;
    if (activeTrack) recordMotion(activeTrack, "cancelled", "home-changed");
    runtime.cancel("home-changed");
    if (controls) controls.enabled = true;
    applyPose(homePose);
    targetRadiusRef.current = null;
    commitPose();
    // homeKey is the scene-generation identity; pose arrays are intentionally
    // read only when that identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeKey, camera, controls]);

  useEffect(() => {
    if (!introReady || !introConfig?.enabled || !controls) return;
    const resolved = resolveIntroConfig(introConfig);
    if (!resolved.enabled) return;
    const requestId = `intro:${introRequestKey}`;
    if (!introGate.claim({ enabled: resolved.enabled, ready: introReady, requestKey: requestId })) return;
    const endPosition = camera.position.clone();
    const target = controls.target.clone();
    startTrack({
      kind: "intro",
      requestId,
      startPosition: resolved.getStartPos(endPosition, target, resolved).toArray(),
      endPosition: endPosition.toArray(),
      startTarget: target.toArray(),
      endTarget: target.toArray(),
      durationMs: resolved.durationMs,
      delayMs: resolved.delayMs,
      easing: resolved.easing,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introRequestKey, introReady, camera, controls, introGate]);

  useEffect(() => {
    if (!focusRequest?.cameraPosition || !focusRequest?.cameraTarget || !controls) return;
    startTrack({
      kind: "hotspotFocus",
      requestId: String(focusRequest.id),
      startPosition: camera.position.toArray(),
      endPosition: focusRequest.cameraPosition,
      startTarget: controls.target.toArray(),
      endTarget: focusRequest.cameraTarget,
      durationMs: focusRequest.transitionPreset === "cut" ? 1 : Math.max(300, focusRequest.durationMs ?? 1200),
      easing: focusRequest.transitionPreset === "cut" ? () => 1 : resolveEasing(focusRequest.easingId),
      completionPayload: focusRequest,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.id, camera, controls]);

  useEffect(() => {
    if (resetKey === initialResetKeyRef.current) return;
    initialResetKeyRef.current = resetKey;
    if (!homePose?.position || !homePose?.target) return;
    startTrack({
      kind: "reset",
      requestId: `reset:${resetKey}`,
      startPosition: camera.position.toArray(),
      endPosition: homePose.position,
      startTarget: controls?.target?.toArray() ?? homePose.target,
      endTarget: homePose.target,
      durationMs: 450,
      easing: (t) => 1 - Math.pow(1 - t, 3),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, camera, controls]);

  useEffect(() => {
    if (!controls) return undefined;
    const beginPointerInteraction = () => {
      const activeTrack = runtime.getTransitionState().track;
      if (activeTrack) recordMotion(activeTrack, "cancelled", lastPointerTypeRef.current);
      runtime.beginUserInteraction(lastPointerTypeRef.current);
      controls.enabled = true;
      targetRadiusRef.current = null;
      onUserInteractionStartRef.current?.();
    };
    const endPointerInteraction = () => {
      runtime.endUserInteraction();
      commitPose();
    };
    const rememberPointerType = (event) => { lastPointerTypeRef.current = event.pointerType || "pointer"; };
    controls.addEventListener("start", beginPointerInteraction);
    controls.addEventListener("end", endPointerInteraction);
    gl.domElement.addEventListener("pointerdown", rememberPointerType, { passive: true });
    return () => {
      controls.removeEventListener("start", beginPointerInteraction);
      controls.removeEventListener("end", endPointerInteraction);
      gl.domElement.removeEventListener("pointerdown", rememberPointerType);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, controls, gl, runtime]);

  useEffect(() => {
    if (!controls) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const activeTrack = runtime.getTransitionState().track;
      if (activeTrack) recordMotion(activeTrack, "cancelled", "wheel");
      runtime.beginUserInteraction("wheel");
      controls.enabled = true;
      onUserInteractionStartRef.current?.();
      const radius = camera.position.distanceTo(controls.target);
      if (targetRadiusRef.current === null) targetRadiusRef.current = radius;
      const delta = Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 100);
      const next = targetRadiusRef.current * (1 + delta * ZOOM_SENSITIVITY);
      targetRadiusRef.current = clampZoomRadius(controls, next);
    };
    gl.domElement.addEventListener("wheel", onWheel, { passive: false });
    return () => gl.domElement.removeEventListener("wheel", onWheel);
  }, [camera, controls, gl, runtime]);

  useFrame((_, delta) => {
    const state = runtime.getTransitionState();
    if (state.mode === "userInteract" && targetRadiusRef.current !== null && controls) {
      const collisionCap = resolveCameraMotionMaxDistance(controls);
      const wasCappedByRoom = targetRadiusRef.current > collisionCap + 0.0001;
      targetRadiusRef.current = clampZoomRadius(controls, targetRadiusRef.current);
      const actual = camera.position.distanceTo(controls.target);
      if (wasCappedByRoom) {
        // Do not spend seconds easing towards a wheel target the room has
        // already rejected. Finish this zoom immediately at the collision cap.
        const direction = scratchDirectionRef.current.copy(camera.position).sub(controls.target).normalize();
        camera.position.copy(controls.target).addScaledVector(direction, targetRadiusRef.current);
        controls.update?.();
        targetRadiusRef.current = null;
        runtime.endUserInteraction();
        commitPose();
        return;
      }
      const next = actual + (targetRadiusRef.current - actual) * ZOOM_LERP;
      if (Math.abs(next - actual) < 0.0001) {
        targetRadiusRef.current = null;
        runtime.endUserInteraction();
        commitPose();
        return;
      }
      const direction = scratchDirectionRef.current.copy(camera.position).sub(controls.target).normalize();
      camera.position.copy(controls.target).addScaledVector(direction, next);
      controls.update?.();
      return;
    }
    const track = state.track;
    if (!track || state.mode === "idle" || state.mode === "userInteract") return;
    const frame = frameRef.current;
    if (frame.delayMs > 0) {
      frame.delayMs = Math.max(0, frame.delayMs - Math.min(delta, MAX_FRAME_DELTA) * 1000);
      return;
    }
    frame.elapsedMs += Math.min(delta, MAX_FRAME_DELTA) * 1000;
    const linear = Math.min(frame.elapsedMs / Math.max(1, track.durationMs), 1);
    const pose = sampleOrbitTrack({
      startPosition: track.startPosition,
      endPosition: track.endPosition,
      startTarget: track.startTarget,
      endTarget: track.endTarget,
      t: track.easing ? track.easing(linear) : linear,
      limits: {
        minDistance: controls?.minDistance,
        maxDistance: resolveCameraMotionMaxDistance(controls),
        minPolarAngle: controls?.minPolarAngle,
        maxPolarAngle: controls?.maxPolarAngle,
      },
    });
    camera.position.fromArray(pose.position);
    controls?.target?.fromArray(pose.target);
    controls?.update?.();
    if (linear < 1) return;
    const completedRequestId = track.requestId;
    if (controls) controls.enabled = true;
    runtime.complete(completedRequestId);
    recordMotion(track, "completed", null);
    commitPose();
    if (track.kind === "hotspotFocus") onFocusCompleteRef.current?.(track.completionPayload);
  });

  useEffect(() => () => {
    const activeTrack = runtime.getTransitionState().track;
    if (activeTrack) recordMotion(activeTrack, "cancelled", "unmount");
    runtime.cancel("unmount");
    if (controls) controls.enabled = true;
  }, [controls, runtime]);

  return null;
}

function roundPose(value) {
  return Number(value.toFixed(4));
}

function clampZoomRadius(controls, value) {
  return Math.max(controls?.minDistance ?? 0.5, Math.min(resolveCameraMotionMaxDistance(controls), value));
}
