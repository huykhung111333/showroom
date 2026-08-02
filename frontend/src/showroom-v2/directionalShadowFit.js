import { Euler, Matrix4, Quaternion, Vector3 } from "three";

const DEFAULT_BOUNDS = Object.freeze({
  center: Object.freeze([0, 0.9, 0]),
  size: Object.freeze([1.2, 1.8, 1.2]),
});

export function computeDirectionalShadowFrustum({
  boundsByPlacementId = {},
  lightPosition = [-6, 8, 6],
  lightTarget = [0, 0, 0],
  placements = [],
  roomConfig = {},
  spaceType = "INFINITE_STUDIO",
} = {}) {
  const eye = vector(lightPosition, [-6, 8, 6]);
  const target = vector(lightTarget, [0, 0, 0]);
  if (eye.distanceToSquared(target) < 0.0001) eye.y += 1;

  const cameraWorld = new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0));
  cameraWorld.setPosition(eye);
  const viewMatrix = cameraWorld.clone().invert();
  const worldPoints = [];

  for (const placement of placements ?? []) {
    const bounds = boundsByPlacementId[placement.id]
      ?? placement?.overrides?.boundsOverride
      ?? DEFAULT_BOUNDS;
    const center = vector(bounds.center, DEFAULT_BOUNDS.center);
    const size = vector(bounds.size, DEFAULT_BOUNDS.size);
    const position = vector(placement.position, [0, 0, 0]);
    const rotation = vector(placement.rotation, [0, 0, 0]);
    const scale = vector(placement.scale, [1, 1, 1]);
    const matrix = new Matrix4().compose(
      position,
      new Quaternion().setFromEuler(new Euler(rotation.x, rotation.y, rotation.z)),
      scale,
    );
    appendBoxCorners(worldPoints, center, size, matrix);
  }

  if (spaceType === "BOUNDED_ROOM") {
    const width = positive(roomConfig.width, 12);
    const depth = positive(roomConfig.depth, 12);
    const height = positive(roomConfig.height, 3);
    appendBoxCorners(
      worldPoints,
      new Vector3(0, height / 2, 0),
      new Vector3(width, height, depth),
      new Matrix4(),
    );
  } else {
    // Infinite studios still need a finite useful receiver area around the
    // authored daylight target; including it also keeps an empty scene valid.
    appendBoxCorners(
      worldPoints,
      target.clone().add(new Vector3(0, 1, 0)),
      new Vector3(8, 4, 8),
      new Matrix4(),
    );
  }

  const lightPoints = worldPoints.map((point) => point.clone().applyMatrix4(viewMatrix));
  const xs = lightPoints.map((point) => point.x);
  const ys = lightPoints.map((point) => point.y);
  const distances = lightPoints.map((point) => -point.z);
  const margin = 1.5;
  const depthMargin = 4;
  const xBounds = paddedAxis(Math.min(...xs), Math.max(...xs), margin, 6);
  const yBounds = paddedAxis(Math.min(...ys), Math.max(...ys), margin, 6);
  const near = Math.max(0.1, Math.min(...distances) - depthMargin);
  const far = Math.max(near + 1, Math.max(...distances) + depthMargin);

  return {
    left: xBounds.min,
    right: xBounds.max,
    top: yBounds.max,
    bottom: yBounds.min,
    near,
    far,
  };
}

function appendBoxCorners(output, center, size, matrix) {
  const half = size.clone().multiplyScalar(0.5);
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        output.push(new Vector3(
          center.x + half.x * x,
          center.y + half.y * y,
          center.z + half.z * z,
        ).applyMatrix4(matrix));
      }
    }
  }
}

function paddedAxis(min, max, margin, minimumSpan) {
  let nextMin = min - margin;
  let nextMax = max + margin;
  const span = nextMax - nextMin;
  if (span < minimumSpan) {
    const center = (nextMin + nextMax) / 2;
    nextMin = center - minimumSpan / 2;
    nextMax = center + minimumSpan / 2;
  }
  return { min: nextMin, max: nextMax };
}

function vector(value, fallback) {
  const source = Array.isArray(value) && value.length === 3 ? value : fallback;
  return new Vector3(
    finite(source[0], fallback[0]),
    finite(source[1], fallback[1]),
    finite(source[2], fallback[2]),
  );
}

function finite(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function positive(value, fallback) {
  return Math.max(0.1, finite(value, fallback));
}
