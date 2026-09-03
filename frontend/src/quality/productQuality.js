export const PRODUCT_QUALITY_PROFILES = Object.freeze({
  high: Object.freeze({ dpr: 1.5, shadowEnabled: true, shadowMapSize: 2048, environmentResolution: 256, hotspotFrameInterval: 1 }),
  balanced: Object.freeze({ dpr: 1.25, shadowEnabled: true, shadowMapSize: 1024, environmentResolution: 256, hotspotFrameInterval: 2 }),
  constrained: Object.freeze({ dpr: 1, shadowEnabled: false, shadowMapSize: 512, environmentResolution: 128, hotspotFrameInterval: 4 }),
});

const RECOMMENDED = Object.freeze({
  triangles: 500_000,
  primitives: 64,
  materials: 32,
  totalTexturePixels: 128_000_000,
  maxTextureDimension: 4096,
});

export function detectProductCapability(source = globalThis) {
  const navigatorValue = source.navigator ?? {};
  const matchMedia = typeof source.matchMedia === "function" ? source.matchMedia.bind(source) : () => ({ matches: false });
  const canvas = source.document?.createElement?.("canvas");
  const gl = canvas?.getContext?.("webgl2") ?? canvas?.getContext?.("webgl");
  const rendererInfo = gl?.getExtension?.("WEBGL_debug_renderer_info");
  const renderer = String(
    rendererInfo
      ? gl?.getParameter?.(rendererInfo.UNMASKED_RENDERER_WEBGL)
      : gl?.getParameter?.(gl.RENDERER) ?? "",
  );
  const capability = {
    coarsePointer: Boolean(matchMedia("(pointer: coarse)").matches),
    reducedMotion: Boolean(matchMedia("(prefers-reduced-motion: reduce)").matches),
    deviceMemory: Number(navigatorValue.deviceMemory ?? 0),
    maxTextureSize: Number(gl?.getParameter?.(gl.MAX_TEXTURE_SIZE) ?? 0),
    // A software backend can advertise a large texture limit while still
    // rendering far too slowly for shadows/composer passes. Treat the known
    // fallback renderers as constrained instead of trusting that limit.
    softwareRenderer: /swiftshader|llvmpipe|software|microsoft basic render/i.test(renderer),
  };
  gl?.getExtension?.("WEBGL_lose_context")?.loseContext?.();
  return capability;
}

export function selectProductQualityTier({ complexity, capability = {} } = {}) {
  if (
    capability.coarsePointer || capability.reducedMotion ||
    capability.softwareRenderer ||
    (capability.deviceMemory > 0 && capability.deviceMemory <= 4) ||
    (capability.maxTextureSize > 0 && capability.maxTextureSize < 8192) ||
    exceedsRecommended(complexity)
  ) return "constrained";
  if (capability.deviceMemory >= 8 && capability.maxTextureSize >= 16384) return "high";
  return "balanced";
}

export function downgradeProductQualityTier(tier) {
  return tier === "high" ? "balanced" : "constrained";
}

export function nextTierAfterFrameWindow({ tier, consecutiveSlowWindows = 0, p95Ms }) {
  const slowWindows = Number(p95Ms) > 33 ? consecutiveSlowWindows + 1 : 0;
  if (slowWindows < 3 || tier === "constrained") return { tier, consecutiveSlowWindows: slowWindows };
  return { tier: downgradeProductQualityTier(tier), consecutiveSlowWindows: 0 };
}

export function getProductQualityProfile(tier) {
  return PRODUCT_QUALITY_PROFILES[tier] ?? PRODUCT_QUALITY_PROFILES.balanced;
}

function exceedsRecommended(complexity) {
  if (!complexity || complexity.analysisStatus === "UNAVAILABLE") return false;
  return Object.entries(RECOMMENDED).some(([metric, limit]) => Number(complexity[metric] ?? 0) > limit);
}
