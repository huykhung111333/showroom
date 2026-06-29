export const DEFAULT_NAVIGATION_CONFIG = {
  mode: "free_roam",
  waypoints: [],
  transitionSpeed: 2.5,
  minTransitionMs: 600,
  maxTransitionMs: 4000,
  easingId: "cinematic",
  headSwayIntensityDeg: 8,
  headSwayFrequency: 1,
  markerDistanceFadeEnabled: false,
  markerDistanceFadeRadius: 15,
  markerLabelsEnabled: true,
  markerOcclusionBehavior: "always_visible",
  introMode: "start_at_entry",
};

export function normalizeNavigationConfig(navigation) {
  return { ...DEFAULT_NAVIGATION_CONFIG, ...(navigation && typeof navigation === "object" ? navigation : {}) };
}

export function setNavigationMode(navigation, mode) {
  return { ...normalizeNavigationConfig(navigation), mode };
}
