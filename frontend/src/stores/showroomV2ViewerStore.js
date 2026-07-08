import { create } from "zustand";

const initialState = {
  showroom: null,
  placements: [],
  activePlacementId: null,
  hoveredPlacementId: null,
  // { label, isEntry } of the waypoint marker currently under the pointer, or
  // null — rendered as a fixed corner hint outside the canvas rather than a
  // 3D-anchored tooltip (see WaypointMarker.jsx / ShowroomV2Viewer.jsx).
  hoveredWaypoint: null,
  needsRelockPrompt: false,
  collisionEnabled: true,
  // Once the visitor has dragged to look around a guided-waypoints showroom
  // once, the "Drag to look around" hint has done its job — never show it
  // again for the rest of this visit (see WaypointNavigation's useFreeLook).
  hasDraggedLook: false,
};

function resolvePlacements(showroom) {
  if (Array.isArray(showroom?.placements)) {
    return showroom.placements;
  }
  if (Array.isArray(showroom?.products)) {
    return showroom.products;
  }
  return [];
}

export const useShowroomV2ViewerStore = create((set, get) => ({
  ...initialState,

  init(showroom) {
    set({
      showroom: showroom ?? null,
      placements: resolvePlacements(showroom),
      activePlacementId: null,
      hoveredPlacementId: null,
      hoveredWaypoint: null,
      needsRelockPrompt: false,
      collisionEnabled: showroom?.roomConfig?.collisionDefault ?? true,
      hasDraggedLook: false,
    });
  },

  openProductModal(placementId) {
    const placement = get().placements.find((item) => item.id === placementId);
    if (!placement || placement.isInteractive === false || !placement.linkedProductId) {
      return;
    }
    // Pointer lock hides the OS cursor and turns mousemove into raw look
    // deltas, so a visitor could click a placement to open the modal yet
    // have no real cursor to work its own UI with. Release it immediately —
    // closeProductModal already does the same, and FpsMovement/PointerLockControls
    // unmount while activePlacementId is set, so there's nothing left that
    // needs the lock while the modal is open.
    globalThis.document?.exitPointerLock?.();
    set({ activePlacementId: placementId });
  },

  closeProductModal() {
    globalThis.document?.exitPointerLock?.();
    set({
      activePlacementId: null,
      needsRelockPrompt: true,
    });
  },

  setRelockPrompt(value) {
    set({ needsRelockPrompt: Boolean(value) });
  },

  setHoveredPlacement(placementId) {
    set({ hoveredPlacementId: placementId ?? null });
  },

  clearHover() {
    set({ hoveredPlacementId: null });
  },

  setHoveredWaypoint(waypoint) {
    set({ hoveredWaypoint: waypoint ?? null });
  },

  toggleCollision() {
    set((state) => ({ collisionEnabled: !state.collisionEnabled }));
  },

  markLookDragged() {
    if (!get().hasDraggedLook) set({ hasDraggedLook: true });
  },
}));
