import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import { resolveTransition } from "../canvas/hotspotTransitions";

const ZOOM_LERP = 0.08;
const ZOOM_SENSITIVITY = 0.0012;

// Reused every zoom frame instead of allocating a fresh Vector3 (see the
// smooth-zoom useFrame below) — avoids per-frame GC churn on weaker devices.
const _zoomDir = new Vector3();

export function CameraFovController({ fov }) {
  const { camera } = useThree();
  useEffect(() => {
    const target = typeof fov === "number" && fov > 0 ? fov : 45;
    if (camera.fov !== target) {
      /* eslint-disable-next-line react-hooks/immutability */
      camera.fov = target;
      camera.updateProjectionMatrix();
    }
  }, [camera, fov]);
  return null;
}

export function CameraHomeController({ target = [0, 0.35, 0] }) {
  const { camera, controls } = useThree();
  const appliedRef = useRef(false);

  useFrame(() => {
    if (appliedRef.current) return;
    const lookTarget = new Vector3(...target);
    if (controls?.target) {
      controls.target.copy(lookTarget);
      controls.update?.();
    } else {
      camera.lookAt(lookTarget);
    }
    appliedRef.current = true;
  }, -2);

  return null;
}

export function SmoothZoomController({ focusActiveRef, introActiveRef, onUserZoomStart, resetKey }) {
  const { camera, controls, gl } = useThree();
  const targetRadius = useRef(null);

  useEffect(() => {
    targetRadius.current = null;
  }, [resetKey]);

  useEffect(() => {
    if (!controls) return undefined;
    function onWheel(event) {
      event.preventDefault();
      onUserZoomStart?.();
      // Wheel zoom never fires OrbitControls' "start" event (drag/touch
      // only), so without this the intro animation keeps driving
      // camera.position every frame and the scroll silently accumulates
      // until the intro finishes, then jumps.
      if (introActiveRef) introActiveRef.current = false;
      const radius = camera.position.distanceTo(controls.target);
      if (targetRadius.current === null) targetRadius.current = radius;
      const delta = Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 100);
      const next = targetRadius.current * (1 + delta * ZOOM_SENSITIVITY);
      targetRadius.current = Math.max(
        controls.minDistance ?? 0.5,
        Math.min(controls.maxDistance ?? 50, next),
      );
    }
    gl.domElement.addEventListener("wheel", onWheel, { passive: false });
    return () => gl.domElement.removeEventListener("wheel", onWheel);
  }, [camera, controls, gl, introActiveRef, onUserZoomStart]);

  useFrame(() => {
    if (introActiveRef?.current || focusActiveRef?.current || !controls) return;
    const minDistance = controls.minDistance ?? 0.5;
    const maxDistance = controls.maxDistance ?? 50;
    const actualRadius = camera.position.distanceTo(controls.target);
    if (targetRadius.current === null) {
      targetRadius.current = Math.max(minDistance, Math.min(maxDistance, actualRadius));
      return;
    }
    targetRadius.current = Math.max(minDistance, Math.min(maxDistance, targetRadius.current));
    const lerpedRadius = actualRadius + (targetRadius.current - actualRadius) * ZOOM_LERP;
    if (Math.abs(lerpedRadius - actualRadius) < 0.0001) return;
    const direction = _zoomDir.copy(camera.position).sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(direction, lerpedRadius);
  });

  return null;
}

export function CameraFocusController({ focusActiveRef, onComplete, request }) {
  const { camera, controls } = useThree();
  const anim = useRef(null);
  const completedRequestId = useRef(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!controls) return undefined;
    function cancelFocus() {
      anim.current = null;
      if (focusActiveRef) focusActiveRef.current = false;
    }
    controls.addEventListener("start", cancelFocus);
    return () => controls.removeEventListener("start", cancelFocus);
  }, [controls, focusActiveRef]);

  useEffect(() => {
    if (!request?.cameraPosition || !request?.cameraTarget) return;
    const targetPos = new Vector3(...request.cameraPosition);
    const targetLook = new Vector3(...request.cameraTarget);

    if (request.transitionPreset === "cut") {
      camera.position.copy(targetPos);
      controls?.target?.copy(targetLook);
      controls?.update?.();
      camera.lookAt(targetLook);
      anim.current = null;
      if (focusActiveRef) focusActiveRef.current = false;
      if (completedRequestId.current !== request.id) {
        completedRequestId.current = request.id;
        onCompleteRef.current?.(request);
      }
      return;
    }

    if (focusActiveRef) focusActiveRef.current = true;
    anim.current = {
      elapsed: 0,
      duration: Math.max(0.3, (request.durationMs ?? 1200) / 1000),
      transition: resolveTransition(request.transitionPreset, request.easingId),
      ctx: {
        startPos: camera.position.clone(),
        startLook: controls?.target?.clone?.() ?? new Vector3(0, 0, 0),
        targetPos,
        targetLook,
      },
      lookScratch: new Vector3(),
      request,
    };
    return () => {
      if (anim.current?.request?.id === request.id) {
        anim.current = null;
        if (focusActiveRef) focusActiveRef.current = false;
      }
    };
  }, [camera, controls, focusActiveRef, request]);

  useFrame((_, delta) => {
    const current = anim.current;
    if (!current) return;
    current.elapsed += delta;
    const t = Math.min(current.elapsed / current.duration, 1);
    current.transition.sample(t, current.ctx, camera.position, current.lookScratch);
    if (controls?.target) {
      controls.target.copy(current.lookScratch);
      controls.update?.();
    } else {
      camera.lookAt(current.lookScratch);
    }
    if (t >= 1) {
      camera.position.copy(current.ctx.targetPos);
      controls?.target?.copy(current.ctx.targetLook);
      controls?.update?.();
      camera.lookAt(current.ctx.targetLook);
      anim.current = null;
      if (focusActiveRef) focusActiveRef.current = false;
      if (completedRequestId.current !== current.request?.id) {
        completedRequestId.current = current.request?.id;
        onCompleteRef.current?.(current.request);
      }
    }
  });

  return null;
}
