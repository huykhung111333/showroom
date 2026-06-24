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
