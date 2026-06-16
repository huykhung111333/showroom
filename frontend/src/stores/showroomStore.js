import { create } from "zustand";
import {
  ENVIRONMENTS,
  isValidEnvironmentId,
} from "../config/environmentConfig";

export const useShowroomStore = create((set) => ({
  products: [],
  selectedProductId: null,
  showroomConfig: null,
  isProductConfigLoading: false,
  hasInitializedShowroom: false,
  inModal: false,
  cameraMode: "orbit",
  hotspotsVisible: true,
  selectedHotspot: null,
  focusedHotspot: null,
  selectedColorId: null,
  selectedMaterialId: null,
  selectedEnvironmentId: null,
  isAutoRotate: true,
  isFullscreen: false,
  isTourActive: false,
  tourAvailable: true,
  currentTourStepIndex: 0,
  autoRotateBeforeTour: true,
  isIntroActive: true,
  hasIntroPlayed: false,
  initializeProducts: (products, selectedProductId) =>
    set({
      products,
      selectedProductId,
      isProductConfigLoading: true,
    }),
  setUiContext: ({ inModal = false } = {}) =>
    set((state) => ({
      inModal,
      ...(inModal && !state.inModal
        ? {
            // entering modal: isolated view, skip intro so finishIntro() can't reset to orbit
            cameraMode: "studio",
            isIntroActive: false,
            hasIntroPlayed: true,
          }
        : !inModal && state.cameraMode === "walk"
          ? { cameraMode: "orbit" }
          : {}),
    })),
  markShowroomInitialized: () => set({ hasInitializedShowroom: true }),
  setSelectedProduct: (selectedProductId) =>
    set((state) => ({
      selectedProductId,
      showroomConfig: null,
      isProductConfigLoading: true,
      cameraMode: "orbit",
      selectedHotspot: null,
      focusedHotspot: null,
      selectedColorId: null,
      selectedMaterialId: null,
      isTourActive: false,
      tourAvailable: true,
      currentTourStepIndex: 0,
      isAutoRotate: state.isTourActive
        ? state.autoRotateBeforeTour
        : state.isAutoRotate,
      isIntroActive: false,
      hasIntroPlayed: true,
    })),
  setShowroomConfig: (showroomConfig, preserveSelection = false) =>
    set({
      showroomConfig,
      selectedColorId: preserveSelection
        ? null
        : showroomConfig.defaultColorId,
      selectedMaterialId: preserveSelection
        ? null
        : showroomConfig.defaultMaterialId,
      isProductConfigLoading: false,
    }),
  setCameraMode: (cameraMode) =>
    set((state) => ({
      cameraMode,
      selectedHotspot: null,
      focusedHotspot: null,
      isTourActive: false,
      isIntroActive: false,
      hasIntroPlayed: true,
      currentTourStepIndex: 0,
      isAutoRotate: state.isTourActive
        ? state.autoRotateBeforeTour
        : state.isAutoRotate,
    })),
  setSelectedHotspot: (hotspotId) => set({ selectedHotspot: hotspotId }),
  setFocusedHotspot: (hotspotId) =>
    set({
      cameraMode: hotspotId ? "focus" : "orbit",
      focusedHotspot: hotspotId,
      isIntroActive: false,
      hasIntroPlayed: true,
    }),
  clearHotspot: () =>
    set((state) => ({
      cameraMode:
        state.cameraMode === "focus" || state.isTourActive
          ? "orbit"
          : state.cameraMode,
      selectedHotspot: null,
      focusedHotspot: null,
      isTourActive: false,
      currentTourStepIndex: state.isTourActive ? 0 : state.currentTourStepIndex,
      isAutoRotate: state.isTourActive
        ? state.autoRotateBeforeTour
        : state.isAutoRotate,
    })),
  setAutoRotate: (isAutoRotate) => set({ isAutoRotate }),
  setFullscreen: (isFullscreen) => set({ isFullscreen }),
  setHotspotsVisible: (hotspotsVisible) => set({ hotspotsVisible }),
  setTourAvailable: (tourAvailable) =>
    set((state) => ({
      tourAvailable,
      ...(tourAvailable ? {} : {
        isTourActive: false,
        currentTourStepIndex: 0,
        isAutoRotate: state.isTourActive ? state.autoRotateBeforeTour : state.isAutoRotate,
      }),
    })),
  setSelectedColor: (selectedColorId) => set({ selectedColorId }),
  setSelectedMaterial: (selectedMaterialId) => set({ selectedMaterialId }),
  setSelectedEnvironment: (selectedEnvironmentId) =>
    set({
      selectedEnvironmentId: isValidEnvironmentId(selectedEnvironmentId)
        ? selectedEnvironmentId
        : ENVIRONMENTS[0]?.id ?? null,
    }),
  finishIntro: () =>
    set({
      cameraMode: "orbit",
      isIntroActive: false,
      hasIntroPlayed: true,
    }),
  resetView: () =>
    set({
      cameraMode: "orbit",
      selectedHotspot: null,
      focusedHotspot: null,
      isTourActive: false,
      isIntroActive: false,
      hasIntroPlayed: true,
      currentTourStepIndex: 0,
      isAutoRotate: true,
    }),
  resetConfig: () =>
    set((state) => ({
      selectedColorId: state.showroomConfig?.defaultColorId ?? null,
      selectedMaterialId: state.showroomConfig?.defaultMaterialId ?? null,
    })),
  startTour: () =>
    set((state) => state.tourAvailable ? ({
      ...getTourState(0, state.isAutoRotate, state.showroomConfig),
      isIntroActive: false,
      hasIntroPlayed: true,
    }) : {}),
  nextTourStep: () =>
    set((state) =>
      getTourState(
        Math.min(
          state.currentTourStepIndex + 1,
          (state.showroomConfig?.tourSteps.length ?? 0) - 1,
        ),
        state.autoRotateBeforeTour,
        state.showroomConfig,
      )
    ),
  previousTourStep: () =>
    set((state) =>
      getTourState(
        Math.max(state.currentTourStepIndex - 1, 0),
        state.autoRotateBeforeTour,
        state.showroomConfig,
      )
    ),
  setTourStep: (index) =>
    set((state) =>
      getTourState(
        Math.min(
          Math.max(index, 0),
          (state.showroomConfig?.tourSteps.length ?? 0) - 1,
        ),
        state.autoRotateBeforeTour,
        state.showroomConfig,
      )
    ),
  exitTour: () =>
    set((state) => ({
      cameraMode: "orbit",
      selectedHotspot: null,
      focusedHotspot: null,
      isTourActive: false,
      isIntroActive: false,
      hasIntroPlayed: true,
      currentTourStepIndex: 0,
      isAutoRotate: state.autoRotateBeforeTour,
    })),
  toggleHotspots: () =>
    set((state) => ({
      hotspotsVisible: !state.hotspotsVisible,
      cameraMode:
        state.cameraMode === "focus" || state.isTourActive
          ? "orbit"
          : state.cameraMode,
      selectedHotspot: null,
      focusedHotspot: null,
      isTourActive: false,
      currentTourStepIndex: state.isTourActive ? 0 : state.currentTourStepIndex,
      isAutoRotate: state.isTourActive
        ? state.autoRotateBeforeTour
        : state.isAutoRotate,
    })),
}));

function getTourState(index, autoRotateBeforeTour, config) {
  const step = config?.tourSteps[index];

  if (!step) {
    return {
      cameraMode: "orbit",
      selectedHotspot: null,
      focusedHotspot: null,
      isTourActive: false,
      currentTourStepIndex: 0,
      isAutoRotate: autoRotateBeforeTour,
      autoRotateBeforeTour,
    };
  }

  const hotspot = config.hotspots.find((item) => item.id === step.hotspotId);

  return {
    cameraMode: "focus",
    selectedHotspot: hotspot?.id ?? null,
    focusedHotspot: hotspot?.id ?? null,
    isTourActive: true,
    currentTourStepIndex: index,
    isAutoRotate: false,
    autoRotateBeforeTour,
  };
}
