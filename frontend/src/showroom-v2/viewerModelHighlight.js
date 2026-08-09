import { Color } from "three";

const PRODUCT_HIGHLIGHT_COLOR = new Color("#38bdf8");
const PRODUCT_COLOR_MIX = 0.08;
const PRODUCT_EMISSIVE_MIX = 0.1;
const PRODUCT_EMISSIVE_INTENSITY = 0.035;

function hasVisibleEmission(color) {
  return Boolean(color && Math.max(color.r, color.g, color.b) > 0.001);
}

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
      const baseEmissive = material.emissive?.clone?.() ?? null;
      bindings.push({
        material,
        baseColor: material.color?.clone?.() ?? null,
        baseEmissive,
        hasBaseEmission: hasVisibleEmission(baseEmissive),
        baseEmissiveIntensity: Number(material.emissiveIntensity ?? 0),
        highlightable: material.transparent !== true && Number(material.opacity ?? 1) >= 0.98,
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
      if (highlighted && binding.highlightable) {
        material.color.lerp(PRODUCT_HIGHLIGHT_COLOR, PRODUCT_COLOR_MIX);
      }
    }
    if (binding.baseEmissive && material.emissive) {
      material.emissive.copy(binding.baseEmissive);
      if (highlighted && binding.highlightable) {
        if (binding.hasBaseEmission) {
          material.emissive.lerp(PRODUCT_HIGHLIGHT_COLOR, PRODUCT_EMISSIVE_MIX);
          material.emissiveIntensity = binding.baseEmissiveIntensity;
        } else {
          material.emissive.copy(PRODUCT_HIGHLIGHT_COLOR);
          material.emissiveIntensity = PRODUCT_EMISSIVE_INTENSITY;
        }
      } else {
        material.emissiveIntensity = binding.baseEmissiveIntensity;
      }
    }
    material.needsUpdate = true;
  }
}

export function disposeViewerHighlightMaterials(bindings) {
  for (const binding of bindings ?? []) binding.material?.dispose?.();
}
