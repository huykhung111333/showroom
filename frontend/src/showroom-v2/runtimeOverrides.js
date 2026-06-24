export function buildRuntimeOverrideState(
  overrides = {},
  config = {},
  defaultEnvironmentId = null,
  isValidEnvironment = () => false,
) {
  const colors = Array.isArray(config.colors) ? config.colors : [];
  const materials = Array.isArray(config.materials) ? config.materials : [];
  const defaultColorId = resolveVariantId(config.defaultColorId, colors);
  const defaultMaterialId = resolveVariantId(config.defaultMaterialId, materials);

  return {
    selectedColorId: resolveVariantId(overrides.colorId, colors) ?? defaultColorId,
    selectedMaterialId: resolveVariantId(overrides.materialId, materials) ?? defaultMaterialId,
    selectedEnvironmentId: isValidEnvironment(overrides.environmentId)
      ? overrides.environmentId
      : defaultEnvironmentId,
    hotspotsVisible: overrides.hotspotsVisible ?? true,
    tourAvailable: overrides.tourAvailable ?? true,
    isIntroActive: overrides.introAnimation ?? true,
  };
}

function resolveVariantId(id, variants) {
  if (id == null) return variants[0]?.id ?? null;
  return variants.some((variant) => variant.id === id) ? id : variants[0]?.id ?? null;
}
