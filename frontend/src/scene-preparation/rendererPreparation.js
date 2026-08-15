export async function prepareRenderer({ gl, scene, camera, timeoutMs = 4_000 }) {
  const startedAt = performanceNow();
  let timeoutId;
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve({ result: "timeout" }), timeoutMs);
  });
  const compile = async () => {
    // `compileAsync` is only safe when the optional extension behind it is
    // actually available. Some renderers (notably headless SwiftShader) keep
    // the method but asynchronously dereference an absent currentProgram.
    // Preserve the legacy/mock path where an extension registry is absent.
    const extensionRegistryAvailable = typeof gl?.extensions?.has === "function";
    const canCompileAsync = typeof gl?.compileAsync === "function"
      && (!extensionRegistryAvailable || gl.extensions.has("KHR_parallel_shader_compile"));
    if (canCompileAsync) {
      try {
        await gl.compileAsync(scene, camera);
        return { result: "ready", fallback: null };
      } catch {
        if (typeof gl?.compile === "function") gl.compile(scene, camera);
        return { result: "degraded", fallback: "compile" };
      }
    }
    try {
      gl?.compile?.(scene, camera);
      return { result: "ready", fallback: "compile" };
    } catch {
      return { result: "degraded", fallback: "none" };
    }
  };
  const result = await Promise.race([compile(), timeout]);
  clearTimeout(timeoutId);
  return { ...result, durationMs: performanceNow() - startedAt };
}

function performanceNow() {
  return globalThis.performance?.now?.() ?? Date.now();
}
