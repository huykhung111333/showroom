import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import {
  createWarmupPoseSequence,
  nextBrowserFrame,
  runIncrementalWarmupTasks,
  settleWithin,
} from "./incrementalWarmup.js";

// A real transition sweeps the camera continuously through many intermediate
// angles, not just its start/end pose — this is how many render passes each
// leg of the warm-up sweep gets, so those in-between views (where different
// objects enter/exit frustum than at either endpoint) get rendered at least
// once before the visitor's first real transition does it live.
const COMPILE_TIMEOUT_MS = 5_000;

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
export function SceneWarmupBridge({ active, extraPoses, homePose, invalidate, onReady, qualityTier = "balanced" }) {
  const { gl, scene, camera } = useThree();
  const startedRef = useRef(false);

  useEffect(() => {
    if (active) {
      startedRef.current = false;
      return undefined;
    }
    if (startedRef.current) return undefined;
    startedRef.current = true;
    const signal = { aborted: false };

    async function warmUp() {
      try {
        // three.js' compileAsync polls each material's program through
        // KHR_parallel_shader_compile. SwiftShader and some integrated GPUs
        // expose the method but not the extension, which leaves a material
        // without currentProgram and throws later from a timer outside this
        // promise's catch. Fall back to the synchronous compile in that case;
        // the incremental render passes below still warm textures/shadows.
        const canCompileAsync = typeof gl.compileAsync === "function"
          && gl.extensions?.has?.("KHR_parallel_shader_compile");
        if (canCompileAsync) {
          await settleWithin(gl.compileAsync(scene, camera), COMPILE_TIMEOUT_MS);
        } else {
          gl.compile?.(scene, camera);
        }
      } catch {
        // Best effort — still reveal the scene even if warm-up itself errors.
      }
      if (signal.aborted) return;

      const savedPosition = camera.position.clone();
      const savedQuaternion = camera.quaternion.clone();

      // compileAsync covers shader/material compilation but not shadow maps or
      // HDR environment (PMREM) processing; a couple of throwaway render
      // passes lets the driver finish that too before the sweep below.
      const initialPasses = qualityTier === "high" ? 2 : 1;
      await runIncrementalWarmupTasks(Array.from({ length: initialPasses }), {
        signal,
        runTask: () => gl.render(scene, camera),
        yieldTask: nextBrowserFrame,
      });

      const poseSequence = createWarmupPoseSequence(homePose, extraPoses, {
        maxExtraPoses: qualityTier === "high" ? 8 : qualityTier === "balanced" ? 3 : 0,
        sweepSubsteps: qualityTier === "high" ? 4 : 2,
      });
      await runIncrementalWarmupTasks(poseSequence, {
        signal,
        runTask: (pose) => {
          camera.position.set(...pose.position);
          camera.lookAt(...pose.target);
          camera.updateMatrixWorld();
          gl.render(scene, camera);
        },
        yieldTask: nextBrowserFrame,
      });

      if (!signal.aborted) {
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
      if (!signal.aborted) onReady?.();
    }

    warmUp();
    return () => { signal.aborted = true; };
  }, [active, gl, scene, camera, extraPoses, homePose, invalidate, onReady, qualityTier]);

  return null;
}
