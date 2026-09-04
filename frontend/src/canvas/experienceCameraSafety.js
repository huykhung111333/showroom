const DEFAULT_CUSTOM = Object.freeze({ leftDegrees: 180, rightDegrees: 180, minPolarDegrees: 0, maxPolarDegrees: 88 });
export const DEFAULT_EXPERIENCE_CAMERA_SAFETY = Object.freeze({ rotationMode: "auto", custom: DEFAULT_CUSTOM });

export function normalizeExperienceCameraSafety(value) {
  const mode = ["auto", "free", "custom"].includes(value?.rotationMode) ? value.rotationMode : "auto";
  const custom = value?.custom ?? {};
  return {
    rotationMode: mode,
    custom: {
      leftDegrees: numberInRange(custom.leftDegrees, 0, 180, DEFAULT_CUSTOM.leftDegrees),
      rightDegrees: numberInRange(custom.rightDegrees, 0, 180, DEFAULT_CUSTOM.rightDegrees),
      minPolarDegrees: numberInRange(custom.minPolarDegrees, 0, 87, DEFAULT_CUSTOM.minPolarDegrees),
      maxPolarDegrees: numberInRange(custom.maxPolarDegrees, 1, 88, DEFAULT_CUSTOM.maxPolarDegrees),
    },
  };
}

export function clampCameraDistanceToRoom({ desiredDistance, hitDistance, productRadius = 1 }) {
  if (!Number.isFinite(desiredDistance) || desiredDistance <= 0 || !Number.isFinite(hitDistance) || hitDistance <= 0) return desiredDistance;
  const clearance = Math.max(0.08, Math.min(0.35, Number(productRadius) * 0.08));
  return Math.max(0.01, Math.min(desiredDistance, Number((hitDistance - clearance).toFixed(4))));
}

export function resolveInitialExperienceCameraCollision({ desiredDistance, hitDistance, probeDistance, productRadius }) {
  const safeDistance = clampCameraDistanceToRoom({ desiredDistance, hitDistance, productRadius });
  const maxDistance = Number.isFinite(hitDistance)
    ? clampCameraDistanceToRoom({ desiredDistance: probeDistance, hitDistance, productRadius })
    : null;
  return { safeDistance, maxDistance };
}

export function unwrapAzimuth(next, previous) {
  let delta = next - previous;
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return previous + delta;
}

export function deriveExperienceRotationLimits({ mode, homeAzimuth, samples, custom }) {
  if (mode === "free") return null;
  if (mode === "custom") {
    const normalized = normalizeExperienceCameraSafety({ rotationMode: mode, custom }).custom;
    return {
      minAzimuth: homeAzimuth - degreesToRadians(normalized.leftDegrees),
      maxAzimuth: homeAzimuth + degreesToRadians(normalized.rightDegrees),
      minPolar: degreesToRadians(normalized.minPolarDegrees),
      maxPolar: degreesToRadians(normalized.maxPolarDegrees),
    };
  }
  const allSamples = Array.isArray(samples) ? samples.filter((sample) => Number.isFinite(sample?.angle)) : [];
  const safe = allSamples.filter((sample) => sample.safe);
  if (!safe.length) return null;
  const step = estimateAngularStep(allSamples);
  const ordered = safe
    .map((sample) => ({ ...sample, angle: unwrapAzimuth(sample.angle, homeAzimuth) }))
    .sort((left, right) => left.angle - right.angle);
  // Auto must never move an author-configured opening view to the nearest
  // safe arc. The guard appends an exact home-angle probe; without one (or if
  // it is blocked), leave azimuth unrestricted and rely on collision only.
  const home = ordered.find((sample) => Math.abs(sample.angle - homeAzimuth) < 0.0001);
  if (!home) return null;
  // The exact probe proves that opening view is safe, but it may sit between
  // two scan-grid samples. Expand from the nearest grid sample so the probe
  // cannot create a false, one-sample-wide arc.
  const gridSamples = ordered.filter((sample) => Math.abs(sample.angle - homeAzimuth) >= 0.0001);
  const anchor = gridSamples.length
    ? gridSamples.reduce((nearest, sample) => (
      Math.abs(sample.angle - homeAzimuth) < Math.abs(nearest.angle - homeAzimuth) ? sample : nearest
    ))
    : home;
  let start = anchor.angle;
  let end = anchor.angle;
  while (ordered.some((sample) => Math.abs(sample.angle - (start - step)) < 0.0001)) start -= step;
  while (ordered.some((sample) => Math.abs(sample.angle - (end + step)) < 0.0001)) end += step;
  if (end - start >= Math.PI * 2 - step / 2) return null;
  return { minAzimuth: start, maxAzimuth: end };
}

export function degreesToRadians(value) { return Number(value) * Math.PI / 180; }

function numberInRange(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
}

function estimateAngularStep(samples) {
  const angles = [...new Set(samples.map((sample) => sample.angle).sort((left, right) => left - right))];
  if (angles.length < 2) return Math.PI * 2;
  const deltas = angles.slice(1).map((angle, index) => angle - angles[index]).filter((delta) => delta > 0.0001).sort((left, right) => left - right);
  // An exact home-angle probe can sit arbitrarily close to a regular scan
  // sample. The middle step represents the scan grid; the smallest would
  // incorrectly split an otherwise continuous arc at the ±180° seam.
  return deltas[Math.floor(deltas.length / 2)] ?? Math.PI * 2;
}
