const COMPONENT_CODES = Object.freeze([
  ["ViewerScene", "viewer_scene"],
  ["SceneWarmupBridge", "scene_warmup"],
  ["ShowroomPostProcessing", "post_processing"],
  ["RendererQualityGovernor", "renderer_quality"],
  ["ViewerRendererMetrics", "renderer_metrics"],
  ["ViewerStreamingBridge", "viewer_streaming"],
]);

// Canvas configuration errors are surfaced by R3F through the surrounding
// React error boundary. Keep the browser-specific message local to this
// classifier: telemetry and UI receive only the bounded reason below.
const WEBGL_CREATION_ERROR = /webgl(?:2)?(?:\s+rendering)?\s+context/i;

export function classifyViewerCanvasFailure(error, errorInfo = {}) {
  const componentStack = typeof errorInfo?.componentStack === "string"
    ? errorInfo.componentStack
    : "";
  const component = COMPONENT_CODES.find(([name]) => componentStack.includes(name))?.[1] ?? "unknown";
  const errorType = error?.name === "TypeError" ? "type_error" : "error";
  return {
    code: component === "unknown" ? "canvas_unknown_error" : `${component}_${errorType}`,
    component,
  };
}

export function resolveViewerCanvasFailureReason(error) {
  const message = typeof error?.message === "string" ? error.message : "";
  return WEBGL_CREATION_ERROR.test(message) ? "webgl_unavailable" : "renderer_failed";
}

export function canCreateViewerWebGlContext(documentRef = globalThis.document) {
  try {
    const canvas = documentRef?.createElement?.("canvas");
    if (!canvas) return false;
    const options = { alpha: false, powerPreference: "high-performance" };
    const context = canvas.getContext("webgl2", options) ?? canvas.getContext("webgl", options);
    if (!context) return false;
    context.getExtension?.("WEBGL_lose_context")?.loseContext?.();
    return true;
  } catch {
    return false;
  }
}
