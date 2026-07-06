const WALL_THICKNESS = 0.3;

export const BLANK_ROOM_DEFAULTS = {
  width: 20,
  depth: 20,
  height: 4,
};

export const INFINITE_STUDIO_DEFAULTS = {
  visitorRadius: 50,
  workspaceRadius: 80,
};

export const MIN_WALK_SPEED = 0.5;
export const MAX_WALK_SPEED = 8;
export const DEFAULT_WALK_SPEED = 2;
export const MIN_EYE_HEIGHT = 1;
export const MAX_EYE_HEIGHT = 2.2;
export const DEFAULT_EYE_HEIGHT = 1.7;
export const MIN_LOOK_SENSITIVITY = 0.3;
export const MAX_LOOK_SENSITIVITY = 2.5;
export const DEFAULT_LOOK_SENSITIVITY = 1;
export const DEFAULT_SPAWN_POINT = { position: [0, 0, 6], direction: [0, 0, -1] };

export function getRoomDimensions(roomConfig) {
  return {
    width: positiveNumber(roomConfig?.width, BLANK_ROOM_DEFAULTS.width),
    depth: positiveNumber(roomConfig?.depth, BLANK_ROOM_DEFAULTS.depth),
    height: positiveNumber(roomConfig?.height, BLANK_ROOM_DEFAULTS.height),
  };
}

export function getInfiniteStudioConfig(roomConfig) {
  return {
    visitorRadius: minNumber(roomConfig?.visitorRadius, 5, INFINITE_STUDIO_DEFAULTS.visitorRadius),
    workspaceRadius: minNumber(roomConfig?.workspaceRadius, 5, INFINITE_STUDIO_DEFAULTS.workspaceRadius),
  };
}

export function getWalkSpeed(roomConfig) {
  const speed = Number(roomConfig?.walkSpeed);
  return Number.isFinite(speed) && speed >= MIN_WALK_SPEED && speed <= MAX_WALK_SPEED
    ? speed
    : DEFAULT_WALK_SPEED;
}

export function getEyeHeight(roomConfig) {
  const height = Number(roomConfig?.eyeHeight);
  return Number.isFinite(height) && height >= MIN_EYE_HEIGHT && height <= MAX_EYE_HEIGHT
    ? height
    : DEFAULT_EYE_HEIGHT;
}

export function getLookSensitivity(roomConfig) {
  const sensitivity = Number(roomConfig?.lookSensitivity);
  return Number.isFinite(sensitivity) && sensitivity >= MIN_LOOK_SENSITIVITY && sensitivity <= MAX_LOOK_SENSITIVITY
    ? sensitivity
    : DEFAULT_LOOK_SENSITIVITY;
}

export function directionToYawDegrees(direction) {
  const normalized = normalizeSpawnDirection(direction);
  return Math.round((Math.atan2(normalized[0], -normalized[2]) * 180) / Math.PI);
}

export function yawDegreesToDirection(degrees) {
  const radians = (Number(degrees) * Math.PI) / 180;
  return [Math.sin(radians), 0, -Math.cos(radians)];
}

export function normalizeSpawnDirection(direction) {
  const source = Array.isArray(direction) && direction.length === 3 ? direction : DEFAULT_SPAWN_POINT.direction;
  const x = Number(source[0]);
  const z = Number(source[2]);
  const length = Math.hypot(x, z);
  if (!Number.isFinite(length) || length < 0.0001) return [...DEFAULT_SPAWN_POINT.direction];
  return [x / length, 0, z / length];
}

export function getSpawnPoint(roomConfig) {
  const source = roomConfig?.spawnPoint ?? {};
  const rawPosition = Array.isArray(source.position) && source.position.length === 3
    ? source.position
    : DEFAULT_SPAWN_POINT.position;
  const position = [
    finiteNumber(rawPosition[0], DEFAULT_SPAWN_POINT.position[0]),
    0,
    finiteNumber(rawPosition[2], DEFAULT_SPAWN_POINT.position[2]),
  ];
  return {
    position,
    direction: normalizeSpawnDirection(source.direction),
  };
}

export function clampSpawnToMovementBounds(spawnPoint, spaceType, roomConfig, collisionEnabled = true) {
  const spawn = spawnPoint ?? getSpawnPoint(roomConfig);
  const bounds = getMovementBounds(spaceType, roomConfig, collisionEnabled);
  if (!bounds) return spawn;
  return {
    ...spawn,
    position: [
      Math.max(bounds.minX, Math.min(bounds.maxX, spawn.position[0])),
      0,
      Math.max(bounds.minZ, Math.min(bounds.maxZ, spawn.position[2])),
    ],
  };
}

export function getRoomBounds(dimensions) {
  const dims = dimensions ?? getRoomDimensions(null);
  return {
    minX: -(dims.width / 2) + WALL_THICKNESS,
    maxX: dims.width / 2 - WALL_THICKNESS,
    minZ: -(dims.depth / 2) + WALL_THICKNESS,
    maxZ: dims.depth / 2 - WALL_THICKNESS,
  };
}

export function getMovementBounds(spaceType, roomConfig, collisionEnabled) {
  if (!collisionEnabled) return null;
  if (spaceType === "INFINITE_STUDIO") {
    const { visitorRadius } = getInfiniteStudioConfig(roomConfig);
    return {
      minX: -visitorRadius,
      maxX: visitorRadius,
      minZ: -visitorRadius,
      maxZ: visitorRadius,
    };
  }
  return getRoomBounds(getRoomDimensions(roomConfig));
}

export function computeEditorZoomLimits(spaceType, roomConfig) {
  if (spaceType === "INFINITE_STUDIO") {
    const { workspaceRadius } = getInfiniteStudioConfig(roomConfig);
    return { minDistance: 0.25, maxDistance: workspaceRadius * 2 };
  }
  const dimensions = getRoomDimensions(roomConfig);
  return {
    minDistance: 0.25,
    maxDistance: Math.max(dimensions.width, dimensions.depth, dimensions.height) * 4,
  };
}

export function computeFloorClamp(box, positionY) {
  if (!box || box.isEmpty?.()) return null;
  const minY = Number(box.min?.y);
  if (!Number.isFinite(minY) || minY >= 0) return null;
  return Number(positionY) - minY;
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function minNumber(value, minimum, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= minimum ? number : fallback;
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
