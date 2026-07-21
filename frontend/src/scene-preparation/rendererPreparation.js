export async function prepareRenderer({ gl, scene, camera, timeoutMs = 4_000 }) {
  const startedAt = performanceNow();
  let timeoutId;
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve({ result: "timeout" }), timeoutMs);
  });
  const compile = async () => {
    if (typeof gl?.compileAsync === "function") {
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
