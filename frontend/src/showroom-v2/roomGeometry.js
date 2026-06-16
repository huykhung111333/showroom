// Parametric blank room geometry helpers for Showroom V2.
// The blank room is a box with floor + 4 walls; no ceiling so lights can shine in.

export const BLANK_ROOM_DEFAULTS = {
  width: 20,
  depth: 20,
  height: 5,
  floorColor: "#e0e0e0",
  wallColor: "#ffffff",
};

export const INFINITE_STUDIO_DEFAULTS = {
  workspaceRadius: 50,
  visitorRadius: 25,
  floorColor: "#f7f7f7",
  backgroundColor: "#ffffff",
  fogDistance: 80,
};

export const DEFAULT_WALK_SPEED = 5;
export const MIN_WALK_SPEED = 1;
export const MAX_WALK_SPEED = 20;

/** Return a validated visitor movement speed in world units per second. */
export function getWalkSpeed(roomConfig) {
  const value = roomConfig?.walkSpeed;
  return typeof value === "number"
    && Number.isFinite(value)
    && value >= MIN_WALK_SPEED
    && value <= MAX_WALK_SPEED
    ? value
    : DEFAULT_WALK_SPEED;
}

/** Extract normalised config from roomConfig for an INFINITE_STUDIO showroom. */
export function getInfiniteStudioConfig(roomConfig) {
  const cfg = roomConfig ?? {};
  return {
    workspaceRadius:
      typeof cfg.workspaceRadius === "number" && cfg.workspaceRadius >= 10
        ? cfg.workspaceRadius
        : INFINITE_STUDIO_DEFAULTS.workspaceRadius,
    visitorRadius:
      typeof cfg.visitorRadius === "number" && cfg.visitorRadius >= 5
        ? cfg.visitorRadius
        : INFINITE_STUDIO_DEFAULTS.visitorRadius,
    floorColor: cfg.floorColor ?? INFINITE_STUDIO_DEFAULTS.floorColor,
    backgroundColor: cfg.backgroundColor ?? INFINITE_STUDIO_DEFAULTS.backgroundColor,
    fogDistance:
      typeof cfg.fogDistance === "number" && cfg.fogDistance >= 10
        ? cfg.fogDistance
        : INFINITE_STUDIO_DEFAULTS.fogDistance,
  };
}

/** Extract normalised room dimensions from a showroom's roomConfig JSON field. */
export function getRoomDimensions(roomConfig) {
  const cfg = roomConfig ?? {};
  return {
    width: typeof cfg.width === "number" && cfg.width > 0 ? cfg.width : BLANK_ROOM_DEFAULTS.width,
    depth: typeof cfg.depth === "number" && cfg.depth > 0 ? cfg.depth : BLANK_ROOM_DEFAULTS.depth,
    height: typeof cfg.height === "number" && cfg.height > 0 ? cfg.height : BLANK_ROOM_DEFAULTS.height,
    floorColor: cfg.floorColor ?? BLANK_ROOM_DEFAULTS.floorColor,
    wallColor: cfg.wallColor ?? BLANK_ROOM_DEFAULTS.wallColor,
  };
}

const MIN_ZOOM = 0.25;

/**
 * Compute OrbitControls zoom limits for the editor based on space type.
 * Bounded/template: max = max(width, depth, height) * 4.
 * Infinite Studio:  max = workspaceRadius * 2.
 */
export function computeEditorZoomLimits(spaceType, roomConfig) {
  if (spaceType === "INFINITE_STUDIO") {
    const { workspaceRadius } = getInfiniteStudioConfig(roomConfig);
    return { minDistance: MIN_ZOOM, maxDistance: workspaceRadius * 2 };
  }
  const dims = getRoomDimensions(roomConfig);
  const maxDim = Math.max(dims.width, dims.depth, dims.height);
  return { minDistance: MIN_ZOOM, maxDistance: maxDim * 4 };
}

/**
 * Given a Three.js Box3 of a placed model and its current world-space Y,
 * returns the corrected Y that places the model's lowest point on the floor (Y=0).
 * Returns null when no clamp is needed or the box is invalid/empty.
 */
export function computeFloorClamp(box3, currentY) {
  if (!box3 || box3.isEmpty()) return null;
  const minY = box3.min.y;
  if (!Number.isFinite(minY) || minY >= 0) return null;
  return currentY - minY;
}

const WALL_THICKNESS = 0.3;

/**
 * Returns the six mesh descriptors (position, geometry args, rotation) that
 * make up a blank rectangular room.  Coordinates: Y-up, origin at floor centre.
 *
 * @param {ReturnType<typeof getRoomDimensions>} dims
 * @returns {{ floor, backWall, frontWall, leftWall, rightWall, ceiling }}
 */
export function buildBlankRoomParts(dims) {
  const { width, depth, height, floorColor, wallColor } = dims;
  const hw = width / 2;
  const hd = depth / 2;
  const T = WALL_THICKNESS;

  return {
    floor: {
      position: [0, 0, 0],
      rotation: [-Math.PI / 2, 0, 0],
      args: [width + T * 2, depth + T * 2],
      color: floorColor,
      receiveShadow: true,
    },
    backWall: {
      position: [0, height / 2, -hd - T / 2],
      rotation: [0, 0, 0],
      args: [width + T * 2, height, T],
      color: wallColor,
      receiveShadow: true,
    },
    frontWall: {
      position: [0, height / 2, hd + T / 2],
      rotation: [0, 0, 0],
      args: [width + T * 2, height, T],
      color: wallColor,
      receiveShadow: true,
    },
    leftWall: {
      position: [-hw - T / 2, height / 2, 0],
      rotation: [0, 0, 0],
      args: [T, height, depth + T * 2],
      color: wallColor,
      receiveShadow: true,
    },
    rightWall: {
      position: [hw + T / 2, height / 2, 0],
      rotation: [0, 0, 0],
      args: [T, height, depth + T * 2],
      color: wallColor,
      receiveShadow: true,
    },
  };
}

/**
 * Returns the movement AABB for a given spaceType, or null when collision is off.
 * Shared by both the editor preview and the public viewer so they behave identically.
 *
 * @param {"INFINITE_STUDIO"|"BOUNDED_ROOM"|"TEMPLATE"|string} spaceType
 * @param {object|null} roomConfig
 * @param {boolean} collisionEnabled
 * @returns {{ minX: number, maxX: number, minZ: number, maxZ: number } | null}
 */
export function getMovementBounds(spaceType, roomConfig, collisionEnabled) {
  if (!collisionEnabled) return null;
  if (spaceType === "INFINITE_STUDIO") {
    const cfg = getInfiniteStudioConfig(roomConfig);
    const r = cfg.visitorRadius;
    return { minX: -r, maxX: r, minZ: -r, maxZ: r };
  }
  return getRoomBounds(getRoomDimensions(roomConfig));
}

/**
 * Derive an AABB (axis-aligned bounding box) for use with collision detection.
 * Returns min/max in world-space XZ (floor plane).
 */
export function getRoomBounds(dims) {
  const { width, depth } = dims;
  const T = WALL_THICKNESS;
  return {
    minX: -(width / 2) + T,
    maxX: width / 2 - T,
    minZ: -(depth / 2) + T,
    maxZ: depth / 2 - T,
  };
}

/**
 * Normalize a placement record into a consistent transform shape.
 * Supports both flat Prisma fields (positionX/Y/Z) and nested objects/arrays
 * that may be set by the editor store after TransformControls drags.
 */
export function normalizePlacementTransform(p) {
  const pos = p.position;
  const rot = p.rotation;
  const scl = p.scale;

  return {
    position: [
      pos?.[0] ?? pos?.x ?? p.positionX ?? 0,
      pos?.[1] ?? pos?.y ?? p.positionY ?? 0,
      pos?.[2] ?? pos?.z ?? p.positionZ ?? 0,
    ],
    rotation: [
      rot?.[0] ?? rot?.x ?? p.rotationX ?? 0,
      rot?.[1] ?? rot?.y ?? p.rotationY ?? 0,
      rot?.[2] ?? rot?.z ?? p.rotationZ ?? 0,
    ],
    scale: [
      scl?.[0] ?? scl?.x ?? p.scaleX ?? 1,
      scl?.[1] ?? scl?.y ?? p.scaleY ?? 1,
      scl?.[2] ?? scl?.z ?? p.scaleZ ?? 1,
    ],
  };
}
