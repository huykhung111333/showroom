export function resolvePostProcessingPreparation({
  enabled = false,
  failedGeneration = null,
  generation = null,
  preparedGeneration = null,
} = {}) {
  const failed = enabled && generation != null && failedGeneration === generation;
  const prepared = enabled && generation != null && preparedGeneration === generation;
  return {
    pending: enabled && !failed && !prepared,
    renderEffects: enabled && !failed,
  };
}
