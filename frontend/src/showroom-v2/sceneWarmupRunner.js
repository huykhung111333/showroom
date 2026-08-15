import {
  createWarmupPoseSequence,
  nextBrowserFrame,
  runIncrementalWarmupTasks,
  settleWithin,
} from "./incrementalWarmup.js";

const COMPILE_TIMEOUT_MS = 5_000;

// GPU warm-up is optional polish, never a prerequisite for using a loaded
// scene. A WebGL context can disappear during a hidden render pass; the
// caller must still be released from its loading state in that case.
export async function warmUpScene({
  gl,
  scene,
  camera,
  extraPoses,
  homePose,
  invalidate,
  onReady,
  qualityTier = "balanced",
  signal,
}) {
  try {
    try {
      const canCompileAsync = typeof gl.compileAsync === "function"
        && gl.extensions?.has?.("KHR_parallel_shader_compile");
      if (canCompileAsync) await settleWithin(gl.compileAsync(scene, camera), COMPILE_TIMEOUT_MS);
      else gl.compile?.(scene, camera);
    } catch {
      // Continue with the best available renderer path.
    }
    if (signal?.aborted) return;

    const savedPosition = camera.position.clone();
    const savedQuaternion = camera.quaternion.clone();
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
    if (!signal?.aborted) {
      if (homePose) {
        camera.position.set(...homePose.position);
        camera.lookAt(...homePose.target);
      } else {
        camera.position.copy(savedPosition);
        camera.quaternion.copy(savedQuaternion);
      }
      camera.updateMatrixWorld();
    }
  } catch {
    // Context loss and driver errors must not leave the loading overlay stuck.
  } finally {
    if (!signal?.aborted) {
      invalidate?.();
      onReady?.();
    }
  }
}
