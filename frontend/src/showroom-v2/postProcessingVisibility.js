import { resolveMeshShadowFlags } from "../canvas/modelShadows.js";

export function shouldExcludeMeshFromGtao(object) {
  if (!object?.isMesh) return false;
  if (object.userData?.excludeFromGtao || object.userData?.placementHitProxy) return true;
  const materials = (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean);
  if (materials.length > 0 && materials.every((material) => material.visible === false)) return true;
  // GTAO eligibility is independent of the authored shadow mode: transparent
  // window glass should not become an opaque depth/normal occluder.
  return !resolveMeshShadowFlags(object.material, {
    transparentShadowMode: "pass-through",
  }).castShadow;
}

export function createGtaoVisibilityController(scene) {
  const excluded = new Set();
  const observed = new Set();

  function inspectSubtree(root) {
    root?.traverse?.((object) => {
      if (observed.has(object)) return;
      observed.add(object);
      object.addEventListener?.("childadded", handleChildAdded);
      object.addEventListener?.("childremoved", handleChildRemoved);
      if (shouldExcludeMeshFromGtao(object)) excluded.add(object);
    });
  }

  function forgetSubtree(root) {
    root?.traverse?.((object) => {
      excluded.delete(object);
      observed.delete(object);
      object.removeEventListener?.("childadded", handleChildAdded);
      object.removeEventListener?.("childremoved", handleChildRemoved);
    });
  }

  function handleChildAdded(event) {
    inspectSubtree(event.child);
  }

  function handleChildRemoved(event) {
    forgetSubtree(event.child);
  }

  inspectSubtree(scene);

  return {
    render(callback) {
      const hidden = [];
      for (const object of excluded) {
        if (!object.visible) continue;
        hidden.push(object);
        object.visible = false;
      }
      try {
        return callback();
      } finally {
        for (const object of hidden) object.visible = true;
      }
    },
    dispose() {
      forgetSubtree(scene);
      excluded.clear();
    },
  };
}
