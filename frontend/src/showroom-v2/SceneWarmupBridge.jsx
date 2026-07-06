import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";

// A real transition sweeps the camera continuously through many intermediate
// angles, not just its start/end pose — this is how many render passes each
// leg of the warm-up sweep gets, so those in-between views (where different
// objects enter/exit frustum than at either endpoint) get rendered at least
// once before the visitor's first real transition does it live.
const SWEEP_SUBSTEPS = 6;

function lerp3(from, to, t) {
  return [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t,
  ];
}

function renderSweep(gl, scene, camera, fromPose, toPose) {
  for (let step = 1; step <= SWEEP_SUBSTEPS; step++) {
    const t = step / SWEEP_SUBSTEPS;
    const position = lerp3(fromPose.position, toPose.position, t);
    const target = lerp3(fromPose.target, toPose.target, t);
    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(target[0], target[1], target[2]);
    camera.updateMatrixWorld();
    gl.render(scene, camera);
  }
}

// Fires onReady only after (a) asset loading is reported done AND (b) the
// renderer has actually warmed up the GPU for the current scene — without
// this, "loaded" (all GLTF/texture fetches resolved) does not mean the first
// visible frame is stutter-free: shader program compilation and texture
// upload happen lazily on first draw, and shadow maps / HDR environment
// PMREM processing are separate GPU work three.js doesn't front-load either.
// Render inside <Canvas>; report the boolean up to a parent outside it.
//
// `active` = true means "still loading, do not warm up yet". Warm-up (re-)runs
// every time `active` goes false->true->false, so this also covers assets
// added mid-session (e.g. an admin dropping in a new placement), not just the
// very first load.
//
// `extraPoses` (optional) = other camera poses worth pre-rendering while still
// hidden, e.g. every waypoint in a guided tour. compileAsync compiles shaders
// for the whole scene regardless of camera, but shadow maps and driver-level
// per-view state are tied to what's actually been rendered from. Rendering
// only *at* each pose isn't quite enough either — a real transition sweeps
// continuously between them, exposing intermediate views (and whatever
// newly-enters-frustum along the way) that a series of static snapshots
// never visits — so this chains through homePose -> extraPoses -> homePose
// with several interpolated render passes per leg, approximating an actual
// walk through the whole tour rather than teleporting between stops.
//
// `homePose` (optional) = the exact pose to leave the camera at afterward, and
// the pose the sweep starts/ends its loop from. Pass this whenever some OTHER
// effect (e.g. the viewer's spawn/entry-waypoint positioning) is also
// responsible for placing the camera — without it this would fall back to
// "whatever the camera happened to be at when warm-up started", which races
// with that other effect depending on which component mounts/fires first,
// and can reveal the scene from the wrong spot.
export function SceneWarmupBridge({ active, extraPoses, homePose, invalidate, onReady }) {
  const { gl, scene, camera } = useThree();
  const startedRef = useRef(false);

  useEffect(() => {
    if (active) {
      startedRef.current = false;
      return undefined;
    }
    if (startedRef.current) return undefined;
    startedRef.current = true;
    let cancelled = false;

    async function warmUp() {
      try {
        if (typeof gl.compileAsync === "function") {
          await gl.compileAsync(scene, camera);
        }
      } catch {
        // Best effort — still reveal the scene even if warm-up itself errors.
      }
      if (cancelled) return;

      const savedPosition = camera.position.clone();
      const savedQuaternion = camera.quaternion.clone();

      // compileAsync covers shader/material compilation but not shadow maps or
      // HDR environment (PMREM) processing; a couple of throwaway render
      // passes lets the driver finish that too before the sweep below.
      for (let i = 0; i < 2; i++) gl.render(scene, camera);

      const poses = Array.isArray(extraPoses) ? extraPoses : [];
      if (poses.length > 0) {
        // Sweep in from homePose (a real look-at target) if we have one;
        // otherwise just start the chain at the first pose itself rather than
        // inventing a target for an unknown starting orientation.
        let previous = homePose ?? poses[0];
        for (const pose of poses) {
          if (cancelled) break;
          renderSweep(gl, scene, camera, previous, pose);
          previous = pose;
        }
        if (!cancelled && homePose) renderSweep(gl, scene, camera, previous, homePose);
      }

      if (!cancelled) {
        if (homePose) {
          camera.position.set(homePose.position[0], homePose.position[1], homePose.position[2]);
          camera.lookAt(homePose.target[0], homePose.target[1], homePose.target[2]);
        } else {
          camera.position.copy(savedPosition);
          camera.quaternion.copy(savedQuaternion);
        }
        camera.updateMatrixWorld();
      }

      invalidate?.();
      if (!cancelled) onReady?.();
    }

    warmUp();
    return () => { cancelled = true; };
  }, [active, gl, scene, camera, extraPoses, homePose, invalidate, onReady]);

  return null;
}
