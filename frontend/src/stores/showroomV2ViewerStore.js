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
    });
  },

  openProductModal(placementId) {
    const placement = get().placements.find((item) => item.id === placementId);
    if (!placement || placement.isInteractive === false || !placement.linkedProductId) {
      return;
    }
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
}));
