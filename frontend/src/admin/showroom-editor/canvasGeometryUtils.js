import { Box3, Mesh } from "three";

/**
 * X3 (MAINT-001): pure Three.js geometry helpers used by the editor's canvas
 * bridges and selection handlers, extracted verbatim out of
 * ShowroomEditorPage.jsx — no behavior change, just moved.
 */

// Bypasses the per-instance `mesh.raycast = noop` override that Model applies
// in editor mode (that override exists so RaycastBridge's ceiling raycasts
// aren't blocked by product meshes — see ShowroomV2Scene.jsx), by invoking
// the real Mesh.prototype method directly. Used only to disambiguate an
// already-detected proxy overlap, never on every pointer move.
export function raycastRealGeometry(raycaster, root) {
  if (!root) return null;
  const intersects = [];
  root.traverse((child) => {
    if (child.isMesh) Mesh.prototype.raycast.call(child, raycaster, intersects);
  });
  if (!intersects.length) return null;
  intersects.sort((a, b) => a.distance - b.distance);
  return intersects[0];
}

export function computeObjectBox(object) {
  if (!object) return null;
  object.updateWorldMatrix?.(true, true);
  const box = new Box3().setFromObject(object);
  return box.isEmpty() ? null : box;
}

export function readRenderer(gl) {
  const context = gl.getContext?.();
  if (!context) return "unknown";
  const debug = context.getExtension?.("WEBGL_debug_renderer_info");
  if (!debug) return context.getParameter(context.RENDERER) || "unknown";
  return context.getParameter(debug.UNMASKED_RENDERER_WEBGL) || "unknown";
}
