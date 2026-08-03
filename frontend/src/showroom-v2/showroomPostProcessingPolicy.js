export function resolveShowroomPostProcessing(effects = {}, quality = {}) {
  const ambientOcclusion = effects?.ambientOcclusion ?? {};
  const bloom = effects?.bloom ?? {};
  const configured = effects?.enabled === true && quality?.postProcessingEnabled === true;
  const ambientOcclusionEnabled = configured
    && ambientOcclusion.enabled === true
    && quality?.ambientOcclusionEnabled === true;
  const bloomEnabled = configured
    && bloom.enabled === true
    && quality?.bloomEnabled === true;
  const enabled = ambientOcclusionEnabled || bloomEnabled;
  return {
    enabled,
    composerSamples: resolveComposerSamples(quality?.composerSamples),
    ambientOcclusion: {
      enabled: ambientOcclusionEnabled,
      intensity: finite(ambientOcclusion.intensity, 1),
      samples: Math.max(1, Math.round(finite(quality?.postProcessingSamples, 8))),
    },
    bloom: {
      enabled: bloomEnabled,
      strength: finite(bloom.strength, 0.3),
      radius: finite(bloom.radius, 0.2),
      threshold: finite(bloom.threshold, 1),
    },
  };
}

export function resolveComposerSamples(configuredSamples, maxSamples = Number.POSITIVE_INFINITY) {
  const configured = Number(configuredSamples);
  if (!Number.isFinite(configured) || configured <= 0) return 0;
  const maximum = Number(maxSamples);
  const cap = Number.isFinite(maximum) ? Math.max(0, Math.floor(maximum)) : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(0, Math.round(configured)), cap);
}

function finite(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
