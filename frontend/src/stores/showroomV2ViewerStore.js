import { create } from "zustand";

const COLLISION_STORAGE_KEY = "showroom-v2-collision";

function getStoredCollision() {
  try {
    const value = localStorage.getItem(COLLISION_STORAGE_KEY);
    return value === null ? true : value === "true";
  } catch {
    return true;
  }
}

export const useShowroomV2ViewerStore = create((set, get) => ({
  // ─── Data ────────────────────────────────────────────────────────────────────
  showroom: null,
  placements: [],

  // ─── Interaction state ───────────────────────────────────────────────────────
  hoveredPlacementId: null,
  activePlacementId: null, // product modal open

  // ─── Navigation state ────────────────────────────────────────────────────────
  collisionEnabled: getStoredCollision(),
  introPlayed: false,
  isPointerLocked: false,
  // True after a product modal is closed — signals ViewerHud to show a
  // "click to re-enter" prompt instead of the first-time enter hint.
  needsRelockPrompt: false,

  // ─── Init ─────────────────────────────────────────────────────────────────────
  init: (showroom) =>
    set({
      showroom,
      placements: showroom.products ?? [],
      hoveredPlacementId: null,
      activePlacementId: null,
      introPlayed: false,
      isPointerLocked: false,
      needsRelockPrompt: false,
      collisionEnabled: showroom.roomConfig?.collisionDefault ?? true,
    }),

  // ─── Hover / click ────────────────────────────────────────────────────────────
  setHoveredPlacement: (id) => set({ hoveredPlacementId: id }),
  clearHover: () => set({ hoveredPlacementId: null }),

  openProductModal: (id) => {
    // Require active pointer lock — prevents R3F mesh click events from reopening the
    // modal when the user clicks to re-enter pointer lock after closing it.
    if (!document.pointerLockElement) return;
    const placement = get().placements.find((item) => item.id === id);
    if (!placement?.isInteractive) return;
    document.exitPointerLock();
    set({ activePlacementId: id, isPointerLocked: false });
  },

  closeProductModal: () => set({ activePlacementId: null, hoveredPlacementId: null, needsRelockPrompt: true }),

  // ─── Pointer lock ─────────────────────────────────────────────────────────────
  setPointerLocked: (isPointerLocked) => set({ isPointerLocked }),
  setRelockPrompt: (needsRelockPrompt) => set({ needsRelockPrompt }),

  // ─── Intro ────────────────────────────────────────────────────────────────────
  markIntroPlayed: () => set({ introPlayed: true }),
  skipIntro: () => set({ introPlayed: true }),

  // ─── Collision ────────────────────────────────────────────────────────────────
  toggleCollision: () =>
    set((state) => {
      const next = !state.collisionEnabled;
      try {
        localStorage.setItem(COLLISION_STORAGE_KEY, String(next));
      } catch {
        // localStorage unavailable — collision preference will not persist
      }
      return { collisionEnabled: next };
    }),

  // ─── Getters ─────────────────────────────────────────────────────────────────
  getActivePlacement: () => {
    const { placements, activePlacementId } = get();
    return placements.find((p) => p.id === activePlacementId) ?? null;
  },

  getHoveredPlacement: () => {
    const { placements, hoveredPlacementId } = get();
    return placements.find((p) => p.id === hoveredPlacementId) ?? null;
  },
}));
