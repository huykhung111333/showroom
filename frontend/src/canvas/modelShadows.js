function isPassThroughMaterial(material) {
  if (!material || typeof material !== "object") return false;
  if (Number(material.alphaTest) > 0) return false;
  if (Number(material.transmission) > 0) return true;
  if (Number.isFinite(Number(material.opacity)) && Number(material.opacity) < 1) return true;
  return material.transparent === true;
}

export function resolveMeshShadowFlags(material, { transparentShadowMode = "legacy" } = {}) {
  if (transparentShadowMode !== "pass-through") {
    return { castShadow: true, receiveShadow: true };
  }
  const materials = (Array.isArray(material) ? material : [material]).filter(Boolean);
  const allMaterialsPassThrough = materials.length > 0 && materials.every(isPassThroughMaterial);
  return allMaterialsPassThrough
    ? { castShadow: false, receiveShadow: false }
    : { castShadow: true, receiveShadow: true };
}

export function enableModelShadows(root, options) {
  root?.traverse?.((object) => {
    if (!object?.isMesh) return;
    const flags = resolveMeshShadowFlags(object.material, options);
    object.castShadow = flags.castShadow;
    object.receiveShadow = flags.receiveShadow;
  });
  return root;
}
