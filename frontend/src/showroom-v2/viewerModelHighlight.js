import { Color } from "three";

const PRODUCT_HIGHLIGHT_COLOR = new Color("#38bdf8");
const PRODUCT_COLOR_MIX = 0.08;
const PRODUCT_EMISSIVE_MIX = 0.35;
const PRODUCT_EMISSIVE_INTENSITY = 0.07;

export function cloneViewerHighlightMaterials(root) {
  const clonesBySource = new Map();
  const bindings = [];
  root?.traverse?.((child) => {
    if (!child.isMesh || !child.material) return;
    const sources = Array.isArray(child.material) ? child.material : [child.material];
    const clonedMaterials = sources.map((source) => {
      if (!source?.clone) return source;
      if (clonesBySource.has(source)) return clonesBySource.get(source);
      const material = source.clone();
      bindings.push({
        material,
        baseColor: material.color?.clone?.() ?? null,
        baseEmissive: material.emissive?.clone?.() ?? null,
        baseEmissiveIntensity: Number(material.emissiveIntensity ?? 0),
      });
      clonesBySource.set(source, material);
      return material;
    });
    child.material = Array.isArray(child.material) ? clonedMaterials : clonedMaterials[0];
  });
  return bindings;
}

export function applyViewerModelHighlight(bindings, highlighted) {
  for (const binding of bindings ?? []) {
    const { material } = binding;
    if (binding.baseColor && material.color) {
      material.color.copy(binding.baseColor);
      if (highlighted) material.color.lerp(PRODUCT_HIGHLIGHT_COLOR, PRODUCT_COLOR_MIX);
    }
    if (binding.baseEmissive && material.emissive) {
      material.emissive.copy(binding.baseEmissive);
      if (highlighted) material.emissive.lerp(PRODUCT_HIGHLIGHT_COLOR, PRODUCT_EMISSIVE_MIX);
      material.emissiveIntensity = highlighted
        ? Math.max(binding.baseEmissiveIntensity, PRODUCT_EMISSIVE_INTENSITY)
        : binding.baseEmissiveIntensity;
    }
    material.needsUpdate = true;
  }
}

export function disposeViewerHighlightMaterials(bindings) {
  for (const binding of bindings ?? []) binding.material?.dispose?.();
}
