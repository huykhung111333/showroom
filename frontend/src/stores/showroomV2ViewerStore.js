import { create } from "zustand";
import { normalizePlacementIdentities } from "../showroom-v2/placementIdentity.js";
import { isViewerProductPlacement } from "../showroom-v2/viewerInteractionPolicy.js";

const initialState = {
  showroom: null,
  placements: [],
  activePlacementId: null,
  hoveredPlacementId: null,
  distantPlacementId: null,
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
    return normalizePlacementIdentities(showroom.placements);
  }
  if (Array.isArray(showroom?.products)) {
    return normalizePlacementIdentities(showroom.products);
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
      distantPlacementId: null,
      hoveredWaypoint: null,
      needsRelockPrompt: false,
      collisionEnabled: showroom?.roomConfig?.collisionDefault ?? true,
      hasDraggedLook: false,
    });
  },

  openProductModal(placementId) {
    const placement = get().placements.find((item) => item.id === placementId);
    if (!isViewerProductPlacement(placement)) {
      return;
    }
    // Pointer lock hides the OS cursor and turns mousemove into raw look
    // deltas, so a visitor could click a placement to open the modal yet
    // have no real cursor to work its own UI with. Release it immediately —
    // closeProductModal already does the same, and FpsMovement/PointerLockControls
    // unmount while activePlacementId is set, so there's nothing left that
    // needs the lock while the modal is open.
    globalThis.document?.exitPointerLock?.();
    // The click that opened this modal is still bubbling (React's onClick
    // and R3F's mesh onClick both fire before the native event reaches
    // `document`), and PointerLockControls' own click-to-lock listener
    // (bound to `document` — see ShowroomV2Viewer.jsx) doesn't unmount
    // until the next render, so it can re-acquire the lock immediately
    // after the exitPointerLock() call above, right there in the same
    // event dispatch — leaving the modal's OrbitControls unusable until
    // the visitor presses Escape. Release it again once this event has
    // fully finished dispatching so that re-lock (if any) is undone.
    globalThis.setTimeout?.(() => globalThis.document?.exitPointerLock?.(), 0);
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
    const placement = get().placements.find((item) => item.id === placementId);
    set({
      hoveredPlacementId: isViewerProductPlacement(placement) ? placement.id : null,
      distantPlacementId: null,
    });
  },

  setAimedPlacement(placementId, inRange) {
    const placement = get().placements.find((item) => item.id === placementId);
    const eligibleId = isViewerProductPlacement(placement) ? placement.id : null;
    set({
      hoveredPlacementId: inRange ? eligibleId : null,
      distantPlacementId: inRange ? null : eligibleId,
    });
  },

  clearHover() {
    set({ hoveredPlacementId: null, distantPlacementId: null });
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
