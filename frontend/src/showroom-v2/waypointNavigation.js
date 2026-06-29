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

export function createWaypoint({ position, facingYaw = 0, label = "", isEntry = false }) {
  return {
    id: crypto.randomUUID(),
    position,
    facingYaw,
    label,
    isEntry,
    connectsTo: [],
  };
}

export function addWaypoint(navigation, partialWaypoint) {
  const current = normalizeNavigationConfig(navigation);
  const waypoint = createWaypoint(partialWaypoint);
  if (current.waypoints.length === 0) waypoint.isEntry = true;
  return { ...current, waypoints: [...current.waypoints, waypoint] };
}

export function setEntryWaypoint(navigation, waypointId) {
  const current = normalizeNavigationConfig(navigation);
  return {
    ...current,
    waypoints: current.waypoints.map((w) => ({ ...w, isEntry: w.id === waypointId })),
  };
}

export function updateWaypoint(navigation, waypointId, patch) {
  const current = normalizeNavigationConfig(navigation);
  return {
    ...current,
    waypoints: current.waypoints.map((w) => (w.id === waypointId ? { ...w, ...patch } : w)),
  };
}

export function connectWaypoints(navigation, fromId, toId, { oneWay = false } = {}) {
  const current = normalizeNavigationConfig(navigation);
  return {
    ...current,
    waypoints: current.waypoints.map((w) => {
      if (w.id === fromId && !w.connectsTo.includes(toId)) {
        return { ...w, connectsTo: [...w.connectsTo, toId] };
      }
      if (!oneWay && w.id === toId && !w.connectsTo.includes(fromId)) {
        return { ...w, connectsTo: [...w.connectsTo, fromId] };
      }
      return w;
    }),
  };
}

export function disconnectWaypoints(navigation, fromId, toId, { bothWays = true } = {}) {
  const current = normalizeNavigationConfig(navigation);
  return {
    ...current,
    waypoints: current.waypoints.map((w) => {
      if (w.id === fromId) return { ...w, connectsTo: w.connectsTo.filter((id) => id !== toId) };
      if (bothWays && w.id === toId) return { ...w, connectsTo: w.connectsTo.filter((id) => id !== fromId) };
      return w;
    }),
  };
}

export function findReferencingWaypoints(navigation, waypointId) {
  const current = normalizeNavigationConfig(navigation);
  return current.waypoints.filter((w) => w.id !== waypointId && w.connectsTo.includes(waypointId));
}

export function removeWaypoint(navigation, waypointId) {
  const current = normalizeNavigationConfig(navigation);
  return {
    ...current,
    waypoints: current.waypoints
      .filter((w) => w.id !== waypointId)
      .map((w) => ({ ...w, connectsTo: w.connectsTo.filter((id) => id !== waypointId) })),
  };
}
