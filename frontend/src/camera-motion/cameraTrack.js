const EPSILON = 1e-6;

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function sphericalFrom(position, target) {
  const x = position[0] - target[0];
  const y = position[1] - target[1];
  const z = position[2] - target[2];
  const radius = Math.max(Math.hypot(x, y, z), EPSILON);
  return { radius, theta: Math.atan2(x, z), phi: Math.acos(clamp(y / radius, -1, 1)) };
}

function positionFromSpherical({ radius, theta, phi }, target) {
  const sinPhi = Math.sin(phi);
  return [target[0] + radius * sinPhi * Math.sin(theta), target[1] + radius * Math.cos(phi), target[2] + radius * sinPhi * Math.cos(theta)];
}

// Samples a valid OrbitControls pose. Cartesian intro paths can leave orbit
// bounds; this representation makes every intermediate pose clamp-safe.
export function sampleOrbitTrack({ startPosition, endPosition, startTarget, endTarget, t, limits = {} }) {
  const progress = clamp(t, 0, 1);
  const target = startTarget.map((value, index) => value + (endTarget[index] - value) * progress);
  const start = sphericalFrom(startPosition, startTarget);
  const end = sphericalFrom(endPosition, endTarget);
  const thetaDelta = Math.atan2(Math.sin(end.theta - start.theta), Math.cos(end.theta - start.theta));
  const spherical = {
    radius: clamp(start.radius + (end.radius - start.radius) * progress, limits.minDistance ?? 0, limits.maxDistance ?? Infinity),
    theta: start.theta + thetaDelta * progress,
    phi: clamp(start.phi + (end.phi - start.phi) * progress, limits.minPolarAngle ?? 0, limits.maxPolarAngle ?? Math.PI),
  };
  return { position: positionFromSpherical(spherical, target), target, spherical };
}
