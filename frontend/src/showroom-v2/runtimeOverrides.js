export function buildRuntimeOverrideState(overrides, config, defaultEnvironmentId, isEnvironmentValid) {
  const value = overrides && typeof overrides === "object" ? overrides : {};
  const colors = new Set((config?.colors ?? []).map((item) => item.id));
  const materials = new Set((config?.materials ?? []).map((item) => item.id));
  const environmentId =
    typeof value.environmentId === "string" && isEnvironmentValid(value.environmentId)
      ? value.environmentId
      : defaultEnvironmentId;
  const introEnabled = typeof value.introAnimation === "boolean" ? value.introAnimation : true;

  return {
    selectedColorId:
      typeof value.colorId === "string" && colors.has(value.colorId)
        ? value.colorId
        : config?.defaultColorId ?? null,
    selectedMaterialId:
      typeof value.materialId === "string" && materials.has(value.materialId)
        ? value.materialId
        : config?.defaultMaterialId ?? null,
    selectedEnvironmentId: environmentId ?? null,
    hotspotsVisible: typeof value.hotspotsVisible === "boolean" ? value.hotspotsVisible : true,
    tourAvailable: typeof value.tourAvailable === "boolean" ? value.tourAvailable : true,
    isTourActive: false,
    currentTourStepIndex: 0,
    isIntroActive: introEnabled,
    hasIntroPlayed: !introEnabled,
  };
}
