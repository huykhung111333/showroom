export function resolveShowroomPostProcessing(effects = {}, quality = {}) {
  const ambientOcclusion = effects?.ambientOcclusion ?? {};
  const bloom = effects?.bloom ?? {};
  const enabled = effects?.enabled === true && quality?.postProcessingEnabled === true;
  return {
    enabled,
    ambientOcclusion: {
      enabled: enabled
        && ambientOcclusion.enabled === true
        && quality?.ambientOcclusionEnabled === true,
      intensity: finite(ambientOcclusion.intensity, 1),
      samples: Math.max(1, Math.round(finite(quality?.postProcessingSamples, 8))),
    },
    bloom: {
      enabled: enabled
        && bloom.enabled === true
        && quality?.bloomEnabled === true,
      strength: finite(bloom.strength, 0.3),
      radius: finite(bloom.radius, 0.2),
      threshold: finite(bloom.threshold, 1),
    },
  };
}

function finite(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
