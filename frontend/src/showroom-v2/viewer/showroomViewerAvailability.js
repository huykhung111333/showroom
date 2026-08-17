export const SHOWROOM_VIEWER_FALLBACK_REASONS = Object.freeze({
  WEBGL_UNAVAILABLE: "webgl_unavailable",
  WEBGL_CONTEXT_LOST: "webgl_context_lost",
  RENDERER_FAILED: "renderer_failed",
});

export function resolveShowroomViewerFallbackReason({ maxTextureSize, rendererFailure } = {}) {
  if (Object.values(SHOWROOM_VIEWER_FALLBACK_REASONS).includes(rendererFailure)) return rendererFailure;
  return Number(maxTextureSize) > 0 ? null : SHOWROOM_VIEWER_FALLBACK_REASONS.WEBGL_UNAVAILABLE;
}
