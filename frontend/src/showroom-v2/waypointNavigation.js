import { INTRO_EASINGS } from "../canvas/introPresets.js";
import { isBlockingHit } from "../canvas/occlusion.js";

// Marker "shape" presets — deliberately a small closed set (like
// CEILING_LIGHT_TYPES) rather than freeform geometry, since this is a
// business admin panel, not a modeling tool.
export const WAYPOINT_MARKER_SHAPES = Object.freeze({
  ORB: "orb",
  RING: "ring",
  DIAMOND: "diamond",
});

// Marker presentation stays showroom-wide. Presets make the common operating
// choices legible while the advanced controls remain available for art direction.
export const MARKER_APPEARANCE_PRESETS = Object.freeze({
  SUBTLE: Object.freeze({
    markerShape: WAYPOINT_MARKER_SHAPES.RING,
    markerColor: "#38bdf8",
    markerScale: 0.9,
    markerOpacity: 0.82,
    markerGlowIntensity: 0,
    markerPulseIntensity: 0,
    markerLightIntensity: 0,
  }),
  STANDARD: Object.freeze({
    markerShape: WAYPOINT_MARKER_SHAPES.ORB,
    markerColor: "#38bdf8",
    markerScale: 1,
    markerOpacity: 0.9,
    markerGlowIntensity: 0.45,
    markerPulseIntensity: 0.08,
    markerLightIntensity: 0,
  }),
  PROMINENT: Object.freeze({
    markerShape: WAYPOINT_MARKER_SHAPES.DIAMOND,
    markerColor: "#fbbf24",
    markerScale: 1.2,
    markerOpacity: 1,
    markerGlowIntensity: 0.7,
    markerPulseIntensity: 0.16,
    markerLightIntensity: 0.3,
  }),
});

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
  markerOcclusionBehavior: "hide_when_occluded",
  ...MARKER_APPEARANCE_PRESETS.STANDARD,
  introMode: "start_at_entry",
};

export function normalizeNavigationConfig(navigation) {
  return { ...DEFAULT_NAVIGATION_CONFIG, ...(navigation && typeof navigation === "object" ? navigation : {}) };
}

export function setNavigationMode(navigation, mode) {
  return { ...normalizeNavigationConfig(navigation), mode };
}

export function createWaypoint({ position, facingYaw = 0, facingPitch = 0, label = "", isEntry = false }) {
  return {
    id: crypto.randomUUID(),
    position,
    facingYaw,
    facingPitch: clampPitchDeg(facingPitch),
    label,
    isEntry,
    connectsTo: [],
  };
}

export function getMarkerAppearancePreset(navigation) {
  const config = normalizeNavigationConfig(navigation);
  for (const [presetId, appearance] of Object.entries(MARKER_APPEARANCE_PRESETS)) {
    if (Object.entries(appearance).every(([key, value]) => config[key] === value)) return presetId.toLowerCase();
  }
  return null;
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

// bounds is the optional { minX, maxX, minZ, maxZ } walkable rectangle from
// roomGeometry's getMovementBounds — the same shape the backend computes in
// getWaypointMovementBounds for the publish-time INVALID_WAYPOINT_POSITION
// check. Passing it lets the editor flag out-of-bounds waypoints live instead
// of only at publish time; omit it to skip that check (e.g. in pure tests).
export function analyzeWaypointGraph(navigation, bounds = null) {
  const current = normalizeNavigationConfig(navigation);
  const waypoints = Array.isArray(current.waypoints) ? current.waypoints : [];
  const byId = new Map(waypoints.map((waypoint) => [waypoint.id, waypoint]));
  const entryWaypoints = waypoints.filter((waypoint) => waypoint?.isEntry === true);
  const entryWaypoint = entryWaypoints.length === 1 ? entryWaypoints[0] : null;
  const invalidEdges = [];

  for (const waypoint of waypoints) {
    const connectsTo = Array.isArray(waypoint?.connectsTo) ? waypoint.connectsTo : [];
    for (const targetId of connectsTo) {
      if (!byId.has(targetId)) invalidEdges.push({ fromId: waypoint.id, toId: targetId });
    }
  }

  const reachableIds = new Set();
  if (entryWaypoint) {
    reachableIds.add(entryWaypoint.id);
    const queue = [entryWaypoint.id];
    while (queue.length > 0) {
      const waypoint = byId.get(queue.shift());
      for (const targetId of waypoint?.connectsTo ?? []) {
        if (!byId.has(targetId) || reachableIds.has(targetId)) continue;
        reachableIds.add(targetId);
        queue.push(targetId);
      }
    }
  }

  const unreachableIds = waypoints
    .filter((waypoint) => entryWaypoint && !reachableIds.has(waypoint.id))
    .map((waypoint) => waypoint.id);

  const outOfBoundsIds = bounds
    ? waypoints.filter((waypoint) => !isPositionWithinBounds(waypoint?.position, bounds)).map((waypoint) => waypoint.id)
    : [];

  const issues = [];
  if (waypoints.length === 0) issues.push("missing_waypoints");
  if (entryWaypoints.length !== 1) issues.push("invalid_entry");
  if (invalidEdges.length > 0) issues.push("invalid_edges");
  if (unreachableIds.length > 0) issues.push("unreachable_waypoints");
  if (outOfBoundsIds.length > 0) issues.push("out_of_bounds");
  if (waypoints.length > 20) issues.push("many_waypoints");

  return {
    waypoints,
    entryWaypoint,
    entryWaypointCount: entryWaypoints.length,
    reachableIds,
    reachableCount: reachableIds.size,
    unreachableIds,
    invalidEdges,
    outOfBoundsIds,
    issueCount: issues.length,
    issues,
  };
}

function isPositionWithinBounds(position, bounds) {
  if (!Array.isArray(position) || position.length !== 3) return true;
  const [x, , z] = position;
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
}

const PITCH_LIMIT_DEG = 85;

// Unit direction from yaw+pitch, matching yawDegreesToDirection's convention at
// pitch=0 (yaw 0 = -Z, yaw 90 = +X). Positive pitch looks up.
export function yawPitchToDirection(yawDeg, pitchDeg) {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  return [
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  ];
}

export function clampPitchDeg(pitchDeg) {
  return Math.min(PITCH_LIMIT_DEG, Math.max(-PITCH_LIMIT_DEG, pitchDeg));
}

export function resolveEasing(easingId) {
  return (INTRO_EASINGS[easingId] ?? INTRO_EASINGS.cinematic).fn;
}

export function computeTransitionDurationMs(distance, navigation) {
  const config = normalizeNavigationConfig(navigation);
  const raw = (distance / config.transitionSpeed) * 1000;
  return Math.min(config.maxTransitionMs, Math.max(config.minTransitionMs, raw));
}

export function shortestAngleDeltaDeg(fromDeg, toDeg) {
  return (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
}

// Pitch has no wrap-around (clamped to +/-PITCH_LIMIT_DEG), so unlike yaw this
// is a plain lerp — no shortest-path handling needed. t is expected to already
// be eased by the caller (the same easedT used for position), so pitch moves
// on the same motion curve as everything else during a transition.
export function interpolatePitchDeg(fromPitchDeg, toPitchDeg, t) {
  const clampedT = Math.min(1, Math.max(0, t));
  return fromPitchDeg + (toPitchDeg - fromPitchDeg) * clampedT;
}

// Interpolates facing yaw from fromYawDeg to toYawDeg over t in [0, 1], using the
// navigation's easing for the base motion and a sine sway (tapered to zero at both
// ends via a triangular window) layered on top for the "head turning" look-around
// feel. Always returns exactly toYawDeg at t=1 so the snap on arrival is seamless.
export function interpolateFacingYawDeg(fromYawDeg, toYawDeg, t, navigation) {
  const config = normalizeNavigationConfig(navigation);
  const clampedT = Math.min(1, Math.max(0, t));
  if (clampedT >= 1) return toYawDeg;
  if (clampedT <= 0) return fromYawDeg;
  const easing = resolveEasing(config.easingId);
  const easedT = easing(clampedT);
  const delta = shortestAngleDeltaDeg(fromYawDeg, toYawDeg);
  const base = fromYawDeg + delta * easedT;
  if (config.headSwayIntensityDeg <= 0) return base;
  const taper = 1 - Math.abs(2 * clampedT - 1);
  const sway = config.headSwayIntensityDeg * Math.sin(config.headSwayFrequency * Math.PI * clampedT) * taper;
  return base + sway;
}

const MARKER_FADE_INNER_BAND = 0.7;

// Markers stay fully opaque out to 70% of the configured radius, then fade
// linearly to 0 by the radius itself — avoids a hard pop in/out at the edge.
export function computeMarkerOpacity(distance, navigation) {
  const config = normalizeNavigationConfig(navigation);
  if (!config.markerDistanceFadeEnabled) return 1;
  const radius = config.markerDistanceFadeRadius;
  const fadeStart = radius * MARKER_FADE_INNER_BAND;
  if (distance <= fadeStart) return 1;
  if (distance >= radius) return 0;
  return 1 - (distance - fadeStart) / (radius - fadeStart);
}

// A ring sits directly on the floor, so an additive billboard behind it reads
// like a fake light pool. Elevated orb and diamond markers keep the halo to
// remain discoverable without requiring a real point light.
export function shouldRenderMarkerGlow(navigation) {
  return normalizeNavigationConfig(navigation).markerShape !== WAYPOINT_MARKER_SHAPES.RING;
}

// closestBlockingDistance is the distance to the nearest scene-geometry hit
// along the camera->marker ray (excluding the marker itself), or null if
// nothing was hit before reaching the marker.
export function shouldHideForOcclusion(distanceToMarker, closestBlockingDistance, behavior) {
  if (behavior !== "hide_when_occluded") return false;
  return isBlockingHit(distanceToMarker, closestBlockingDistance);
}
