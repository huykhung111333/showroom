import { create } from "zustand";

export const useShowroomV2EditorStore = create((set, get) => ({
  // ─── Data ────────────────────────────────────────────────────────────────────
  showroom: null,
  placements: [],
  selectedPlacementId: null,

  // ─── Editor state ────────────────────────────────────────────────────────────
  snapEnabled: false,
  snapSize: 0.25,
  gizmoMode: "translate", // "translate" | "rotate" | "scale"
  isDirty: false,
  hasDraft: false,
  isPreviewMode: false,

  // ─── Init ─────────────────────────────────────────────────────────────────────
  init: (showroom) =>
    set({
      showroom,
      placements: showroom.products ?? [],
      selectedPlacementId: null,
      isDirty: false,
      hasDraft: !!showroom.draft,
      isPreviewMode: false,
    }),

  // ─── Selection ────────────────────────────────────────────────────────────────
  selectPlacement: (id) => set({ selectedPlacementId: id }),
  clearSelection: () => set({ selectedPlacementId: null }),

  // ─── Placement mutations (local only — call API separately to persist) ────────
  addPlacement: (placement) =>
    set((state) => ({
      placements: [...state.placements, placement],
      selectedPlacementId: placement.id,
      isDirty: true,
    })),

  updatePlacementTransform: (id, { position, rotation, scale }) =>
    set((state) => ({
      placements: state.placements.map((p) =>
        p.id === id
          ? {
              ...p,
              ...(position !== undefined && { position }),
              ...(rotation !== undefined && { rotation }),
              ...(scale !== undefined && { scale }),
            }
          : p,
      ),
      isDirty: true,
    })),

  updatePlacementOverrides: (id, overrides) =>
    set((state) => ({
      placements: state.placements.map((p) =>
        p.id === id ? { ...p, overrides } : p,
      ),
      isDirty: true,
    })),

  updatePlacementInteractive: (id, isInteractive) =>
    set((state) => ({
      placements: state.placements.map((p) =>
        p.id === id ? { ...p, isInteractive } : p,
      ),
      isDirty: true,
    })),

  removePlacement: (id) =>
    set((state) => ({
      placements: state.placements.filter((p) => p.id !== id),
      selectedPlacementId:
        state.selectedPlacementId === id ? null : state.selectedPlacementId,
      isDirty: true,
    })),

  // ─── Showroom config mutations ────────────────────────────────────────────────
  updateRoomConfig: (roomConfig) =>
    set((state) => ({
      showroom: { ...state.showroom, roomConfig },
      isDirty: true,
    })),

  updateShowroomField: (fields) =>
    set((state) => ({
      showroom: { ...state.showroom, ...fields },
      isDirty: true,
    })),

  setSpawnPoint: (spawnPoint) =>
    set((state) => ({
      showroom: {
        ...state.showroom,
        roomConfig: { ...(state.showroom.roomConfig ?? {}), spawnPoint },
      },
      isDirty: true,
    })),

  markSaved: () => set({ isDirty: false }),

  // ─── Editor preferences ───────────────────────────────────────────────────────
  setSnapEnabled: (snapEnabled) => set({ snapEnabled }),
  setSnapSize: (snapSize) => set({ snapSize }),
  setGizmoMode: (gizmoMode) => set({ gizmoMode }),
  setPreviewMode: (isPreviewMode) => set({ isPreviewMode }),

  // ─── Getters ──────────────────────────────────────────────────────────────────
  getSelectedPlacement: () => {
    const { placements, selectedPlacementId } = get();
    return placements.find((p) => p.id === selectedPlacementId) ?? null;
  },
}));
