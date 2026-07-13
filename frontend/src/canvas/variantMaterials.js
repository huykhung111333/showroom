import { Color } from "three";

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeTargetNames(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry) => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean))];
}

export function collectModelMaterialOptions(root) {
  const names = new Map();
  root?.traverse?.((object) => {
    if (!object?.isMesh) return;
    for (const material of toMaterialArray(object.material)) {
      const name = material?.name?.trim();
      if (!name) continue;
      const current = names.get(name) ?? { name, meshCount: 0 };
      current.meshCount += 1;
      names.set(name, current);
    }
  });
  return [...names.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export function prepareVariantMaterials(root) {
  root?.traverse?.((object) => {
    if (!object?.isMesh || !object.material) return;
    object.material = Array.isArray(object.material)
      ? object.material.map(cloneMaterialForVariants)
      : cloneMaterialForVariants(object.material);
  });
}

// Dispose the per-mount material clones that prepareVariantMaterials created,
// freeing their GPU program/state when a model is swapped or the viewer
// unmounts. Only clones we tagged (userData.variantOriginal) are disposed —
// never the shared GLTF-cache originals, and never geometry/textures (which
// stay shared with the cache; material.dispose() does not touch textures).
export function disposeVariantMaterials(root) {
  root?.traverse?.((object) => {
    if (!object?.isMesh) return;
    for (const mat of toMaterialArray(object.material)) {
      if (mat?.userData?.variantOriginal) mat.dispose?.();
    }
  });
}

export function applyVariantOverrides(root, { color, material } = {}) {
  const colorTargets = new Set(normalizeTargetNames(color?.targetMaterialNames));
  const materialTargets = new Set(normalizeTargetNames(material?.targetMaterialNames));
  const hasColor = color && colorTargets.size > 0 && !color.preserveOriginal && HEX_RE.test(color.value ?? "");
  const hasMaterial = material && materialTargets.size > 0 && !material.preserveOriginal;

  root?.traverse?.((object) => {
    if (!object?.isMesh) return;
    for (const mat of toMaterialArray(object.material)) {
      resetVariantMaterial(mat);
      const name = mat?.name;
      if (!name) continue;
      if (hasColor && colorTargets.has(name) && mat.color) {
        mat.color.set(new Color(color.value));
      }
      if (hasMaterial && materialTargets.has(name)) {
        if (material.roughness != null && "roughness" in mat) mat.roughness = material.roughness;
        if (material.metalness != null && "metalness" in mat) mat.metalness = material.metalness;
      }
      mat.needsUpdate = true;
    }
  });
}

export function applyMaterialTargetHighlight(root, selectedMaterialName) {
  const selected = typeof selectedMaterialName === "string" ? selectedMaterialName.trim() : "";
  root?.traverse?.((object) => {
    if (!object?.isMesh) return;
    for (const mat of toMaterialArray(object.material)) {
      if (!selected || mat?.name !== selected) continue;
      if (mat.emissive) {
        mat.emissive.set("#38bdf8");
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 0, 0.65);
      } else if (mat.color) {
        mat.color.lerp(new Color("#38bdf8"), 0.45);
      }
      mat.needsUpdate = true;
    }
  });
}

export function resolveActiveVariant(config, previewColorId, previewMaterialId) {
  const colors = Array.isArray(config?.colors) ? config.colors : [];
  const materials = Array.isArray(config?.materials) ? config.materials : [];
  const activeColorId = previewColorId ?? config?.defaultColorId ?? colors[0]?.id ?? null;
  const activeMaterialId = previewMaterialId ?? config?.defaultMaterialId ?? materials[0]?.id ?? null;
  return {
    color: colors.find((entry) => entry.id === activeColorId) ?? null,
    material: materials.find((entry) => entry.id === activeMaterialId) ?? null,
    activeColorId,
    activeMaterialId,
  };
}

function cloneMaterialForVariants(material) {
  const cloned = material.clone();
  cloned.userData = {
    ...cloned.userData,
    variantOriginal: snapshotMaterial(cloned),
  };
  return cloned;
}

function snapshotMaterial(material) {
  return {
    color: material.color?.clone?.() ?? null,
    emissive: material.emissive?.clone?.() ?? null,
    emissiveIntensity: "emissiveIntensity" in material ? material.emissiveIntensity : undefined,
    roughness: "roughness" in material ? material.roughness : undefined,
    metalness: "metalness" in material ? material.metalness : undefined,
  };
}

function resetVariantMaterial(material) {
  const original = material?.userData?.variantOriginal;
  if (!original) return;
  if (original.color && material.color) material.color.copy(original.color);
  if (original.emissive && material.emissive) material.emissive.copy(original.emissive);
  if (original.emissiveIntensity !== undefined && "emissiveIntensity" in material) {
    material.emissiveIntensity = original.emissiveIntensity;
  }
  if (original.roughness !== undefined && "roughness" in material) material.roughness = original.roughness;
  if (original.metalness !== undefined && "metalness" in material) material.metalness = original.metalness;
}

function toMaterialArray(material) {
  if (!material) return [];
  return Array.isArray(material) ? material.filter(Boolean) : [material];
}
