import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  BLANK_ROOM_DEFAULTS,
  DEFAULT_WALK_SPEED,
  DEFAULT_EYE_HEIGHT,
  DEFAULT_SPAWN_POINT,
  INFINITE_STUDIO_DEFAULTS,
  MAX_WALK_SPEED,
  MIN_WALK_SPEED,
  clampPositionToMovementBounds,
  clampSpawnToMovementBounds,
  computeEditorZoomLimits,
  computeFloorClamp,
  getEyeHeight,
  getMovementBounds,
  getRoomBounds,
  getRoomDimensions,
  getInfiniteStudioConfig,
  getSpawnPoint,
  getVisitorShape,
  getWalkSpeed,
  normalizeSpawnDirection,
  directionToYawDegrees,
  yawDegreesToDirection,
} from "../src/showroom-v2/roomGeometry.js";

const WALL_THICKNESS = 0.3;

describe("getRoomDimensions", () => {
  it("returns defaults when roomConfig is null", () => {
    const dims = getRoomDimensions(null);
    assert.equal(dims.width, BLANK_ROOM_DEFAULTS.width);
    assert.equal(dims.depth, BLANK_ROOM_DEFAULTS.depth);
    assert.equal(dims.height, BLANK_ROOM_DEFAULTS.height);
  });

  it("uses provided values", () => {
    const dims = getRoomDimensions({ width: 30, depth: 15, height: 4 });
    assert.equal(dims.width, 30);
    assert.equal(dims.depth, 15);
    assert.equal(dims.height, 4);
  });

  it("falls back to default for non-positive width", () => {
    const dims = getRoomDimensions({ width: 0, depth: 10, height: 3 });
    assert.equal(dims.width, BLANK_ROOM_DEFAULTS.width);
  });
});

describe("getInfiniteStudioConfig", () => {
  it("returns defaults when roomConfig is null", () => {
    const cfg = getInfiniteStudioConfig(null);
    assert.equal(cfg.visitorRadius, INFINITE_STUDIO_DEFAULTS.visitorRadius);
    assert.equal(cfg.workspaceRadius, INFINITE_STUDIO_DEFAULTS.workspaceRadius);
  });

  it("uses any positive provided visitorRadius, with no artificial floor", () => {
    assert.equal(getInfiniteStudioConfig({ visitorRadius: 25 }).visitorRadius, 25);
    assert.equal(getInfiniteStudioConfig({ visitorRadius: 2 }).visitorRadius, 2);
    assert.equal(getInfiniteStudioConfig({ visitorRadius: 0.5 }).visitorRadius, 0.5);
  });

  it("falls back to default only for non-positive or invalid visitorRadius", () => {
    assert.equal(getInfiniteStudioConfig({ visitorRadius: 0 }).visitorRadius, INFINITE_STUDIO_DEFAULTS.visitorRadius);
    assert.equal(getInfiniteStudioConfig({ visitorRadius: -5 }).visitorRadius, INFINITE_STUDIO_DEFAULTS.visitorRadius);
    assert.equal(getInfiniteStudioConfig({ visitorRadius: Number.NaN }).visitorRadius, INFINITE_STUDIO_DEFAULTS.visitorRadius);
  });
});

describe("getWalkSpeed", () => {
  it("returns the default when roomConfig is null", () => {
    assert.equal(getWalkSpeed(null), DEFAULT_WALK_SPEED);
  });

  it("uses a configured speed within the supported range", () => {
    assert.equal(getWalkSpeed({ walkSpeed: 2.5 }), 2.5);
    assert.equal(getWalkSpeed({ walkSpeed: MIN_WALK_SPEED }), MIN_WALK_SPEED);
    assert.equal(getWalkSpeed({ walkSpeed: MAX_WALK_SPEED }), MAX_WALK_SPEED);
  });

  it("falls back to the default for invalid or out-of-range speeds", () => {
    assert.equal(getWalkSpeed({ walkSpeed: 0 }), DEFAULT_WALK_SPEED);
    assert.equal(getWalkSpeed({ walkSpeed: MAX_WALK_SPEED + 1 }), DEFAULT_WALK_SPEED);
    assert.equal(getWalkSpeed({ walkSpeed: Number.POSITIVE_INFINITY }), DEFAULT_WALK_SPEED);
  });
});

describe("visitor spawn helpers", () => {
  it("returns default eye height for invalid values", () => {
    assert.equal(getEyeHeight(null), DEFAULT_EYE_HEIGHT);
    assert.equal(getEyeHeight({ eyeHeight: 0.5 }), DEFAULT_EYE_HEIGHT);
    assert.equal(getEyeHeight({ eyeHeight: 1.8 }), 1.8);
  });

  it("normalizes spawn position to the floor and direction to horizontal", () => {
    const spawn = getSpawnPoint({
      spawnPoint: { position: [2, 1.7, 4], direction: [10, 3, 0] },
    });
    assert.deepEqual(spawn.position, [2, 0, 4]);
    assert.deepEqual(spawn.direction, [1, 0, 0]);
  });

  it("falls back when spawn direction has no horizontal length", () => {
    assert.deepEqual(normalizeSpawnDirection([0, 5, 0]), DEFAULT_SPAWN_POINT.direction);
  });

  it("clamps spawn to movement bounds", () => {
    const spawn = clampSpawnToMovementBounds(
      { position: [100, 0, -100], direction: [0, 0, -1] },
      "BOUNDED_ROOM",
      { width: 10, depth: 8 },
      true,
    );
    assert.equal(spawn.position[0], 5 - WALL_THICKNESS);
    assert.equal(spawn.position[2], -4 + WALL_THICKNESS);
  });

  it("clamps spawn to a circular Infinite studio boundary by distance, not per-axis", () => {
    const spawn = clampSpawnToMovementBounds(
      { position: [100, 0, 100], direction: [0, 0, -1] },
      "INFINITE_STUDIO",
      { visitorRadius: 10, visitorShape: "circle" },
      true,
    );
    assert.ok(Math.abs(Math.hypot(spawn.position[0], spawn.position[2]) - 10) < 1e-9);
  });
});

describe("getRoomBounds", () => {
  it("shrinks bounds by WALL_THICKNESS on each side", () => {
    const dims = getRoomDimensions({ width: 20, depth: 20 });
    const bounds = getRoomBounds(dims);
    assert.equal(bounds.minX, -(20 / 2) + WALL_THICKNESS);
    assert.equal(bounds.maxX, 20 / 2 - WALL_THICKNESS);
    assert.equal(bounds.minZ, -(20 / 2) + WALL_THICKNESS);
    assert.equal(bounds.maxZ, 20 / 2 - WALL_THICKNESS);
  });
});

describe("getMovementBounds — the shared helper", () => {
  it("returns null when collisionEnabled is false regardless of spaceType", () => {
    assert.equal(getMovementBounds("BOUNDED_ROOM", {}, false), null);
    assert.equal(getMovementBounds("INFINITE_STUDIO", {}, false), null);
    assert.equal(getMovementBounds("TEMPLATE", {}, false), null);
  });

  it("BOUNDED_ROOM returns wall-shrunk AABB matching getRoomBounds", () => {
    const roomConfig = { width: 20, depth: 10 };
    const bounds = getMovementBounds("BOUNDED_ROOM", roomConfig, true);
    assert.ok(bounds !== null);
    assert.equal(bounds.minX, -(20 / 2) + WALL_THICKNESS);
    assert.equal(bounds.maxX, 20 / 2 - WALL_THICKNESS);
    assert.equal(bounds.minZ, -(10 / 2) + WALL_THICKNESS);
    assert.equal(bounds.maxZ, 10 / 2 - WALL_THICKNESS);
  });

  it("TEMPLATE falls back to BOUNDED_ROOM geometry (uses getRoomDimensions defaults)", () => {
    const bounds = getMovementBounds("TEMPLATE", null, true);
    assert.ok(bounds !== null);
    // Should equal default 20×20 room bounds
    const defaultBounds = getRoomBounds(getRoomDimensions(null));
    assert.deepEqual(bounds, defaultBounds);
  });

  it("INFINITE_STUDIO uses visitorRadius as square bounds", () => {
    const roomConfig = { visitorRadius: 30 };
    const bounds = getMovementBounds("INFINITE_STUDIO", roomConfig, true);
    assert.ok(bounds !== null);
    assert.equal(bounds.minX, -30);
    assert.equal(bounds.maxX, 30);
    assert.equal(bounds.minZ, -30);
    assert.equal(bounds.maxZ, 30);
  });

  it("INFINITE_STUDIO falls back to default visitorRadius when config is null", () => {
    const bounds = getMovementBounds("INFINITE_STUDIO", null, true);
    const r = INFINITE_STUDIO_DEFAULTS.visitorRadius;
    assert.equal(bounds.minX, -r);
    assert.equal(bounds.maxX, r);
    assert.equal(bounds.minZ, -r);
    assert.equal(bounds.maxZ, r);
  });

  it("INFINITE_STUDIO visitorRadius is always larger than BOUNDED_ROOM defaults (parity check)", () => {
    // Visitor can roam a larger area in INFINITE_STUDIO than in a default room
    const infBounds = getMovementBounds("INFINITE_STUDIO", null, true);
    const roomBounds = getMovementBounds("BOUNDED_ROOM", null, true);
    assert.ok(infBounds.maxX > roomBounds.maxX);
  });

  it("BOUNDED_ROOM bounds are unaffected by floorVisible/wallsVisible (display vs. collision stay separate)", () => {
    const roomConfig = { width: 20, depth: 10 };
    const visibleBounds = getMovementBounds("BOUNDED_ROOM", roomConfig, true);
    const hiddenBounds = getMovementBounds(
      "BOUNDED_ROOM",
      { ...roomConfig, floorVisible: false, wallsVisible: false },
      true,
    );
    assert.deepEqual(hiddenBounds, visibleBounds);
  });
});

describe("getVisitorShape", () => {
  it("defaults to square for missing or invalid values", () => {
    assert.equal(getVisitorShape(null), "square");
    assert.equal(getVisitorShape({}), "square");
    assert.equal(getVisitorShape({ visitorShape: "hexagon" }), "square");
  });

  it("returns circle only when explicitly set", () => {
    assert.equal(getVisitorShape({ visitorShape: "circle" }), "circle");
  });
});

describe("clampPositionToMovementBounds", () => {
  it("matches the existing per-axis clamp for square/BOUNDED_ROOM/TEMPLATE (regression)", () => {
    const roomConfig = { width: 10, depth: 8 };
    const clamped = clampPositionToMovementBounds(100, -100, "BOUNDED_ROOM", roomConfig, true);
    assert.equal(clamped.x, 5 - WALL_THICKNESS);
    assert.equal(clamped.z, -4 + WALL_THICKNESS);
  });

  it("Infinite studio square shape (default) clamps per-axis, same as getMovementBounds", () => {
    const roomConfig = { visitorRadius: 10 };
    const clamped = clampPositionToMovementBounds(100, 3, "INFINITE_STUDIO", roomConfig, true);
    assert.equal(clamped.x, 10);
    assert.equal(clamped.z, 3);
  });

  it("Infinite studio circle shape clamps by distance from center, preserving direction", () => {
    const roomConfig = { visitorRadius: 10, visitorShape: "circle" };
    const clamped = clampPositionToMovementBounds(30, 40, "INFINITE_STUDIO", roomConfig, true);
    assert.ok(Math.abs(Math.hypot(clamped.x, clamped.z) - 10) < 1e-9);
    // direction preserved: 30:40 == 3:4 ratio
    assert.ok(Math.abs(clamped.x / clamped.z - 30 / 40) < 1e-9);
  });

  it("Infinite studio circle shape leaves points already inside the radius unchanged", () => {
    const roomConfig = { visitorRadius: 10, visitorShape: "circle" };
    const clamped = clampPositionToMovementBounds(3, 4, "INFINITE_STUDIO", roomConfig, true);
    assert.equal(clamped.x, 3);
    assert.equal(clamped.z, 4);
  });

  it("returns the position unchanged when collisionEnabled is false", () => {
    const clamped = clampPositionToMovementBounds(1000, 1000, "INFINITE_STUDIO", { visitorRadius: 10 }, false);
    assert.equal(clamped.x, 1000);
    assert.equal(clamped.z, 1000);
  });
});

describe("computeEditorZoomLimits", () => {
  it("returns 0.25 as minDistance for bounded room", () => {
    const { minDistance } = computeEditorZoomLimits("BOUNDED_ROOM", null);
    assert.equal(minDistance, 0.25);
  });

  it("bounded room max = max(width,depth,height)*4 using defaults", () => {
    const { maxDistance } = computeEditorZoomLimits("BOUNDED_ROOM", null);
    const maxDim = Math.max(BLANK_ROOM_DEFAULTS.width, BLANK_ROOM_DEFAULTS.depth, BLANK_ROOM_DEFAULTS.height);
    assert.equal(maxDistance, maxDim * 4);
  });

  it("bounded room uses provided dimensions", () => {
    const { maxDistance } = computeEditorZoomLimits("BOUNDED_ROOM", { width: 30, depth: 15, height: 6 });
    assert.equal(maxDistance, 30 * 4); // max(30,15,6)=30
  });

  it("infinite studio max = workspaceRadius*2 using defaults", () => {
    const { maxDistance } = computeEditorZoomLimits("INFINITE_STUDIO", null);
    assert.equal(maxDistance, INFINITE_STUDIO_DEFAULTS.workspaceRadius * 2);
  });

  it("infinite studio max uses provided workspaceRadius", () => {
    const { maxDistance } = computeEditorZoomLimits("INFINITE_STUDIO", { workspaceRadius: 40 });
    assert.equal(maxDistance, 80);
  });

  it("template room uses bounded room logic", () => {
    const { minDistance, maxDistance } = computeEditorZoomLimits("TEMPLATE", null);
    assert.equal(minDistance, 0.25);
    assert.ok(maxDistance > 0);
  });
});

// Minimal Box3 stub for floor-clamp unit tests (no Three.js dependency)
function makeBox3(minY, empty = false) {
  return { min: { y: minY }, isEmpty: () => empty };
}

describe("computeFloorClamp", () => {
  it("returns null for empty box", () => {
    assert.equal(computeFloorClamp(makeBox3(-1, true), 2), null);
  });

  it("returns null when null box passed", () => {
    assert.equal(computeFloorClamp(null, 2), null);
  });

  it("returns null when min Y already at 0", () => {
    assert.equal(computeFloorClamp(makeBox3(0), 2), null);
  });

  it("returns null when min Y above 0", () => {
    assert.equal(computeFloorClamp(makeBox3(0.5), 2), null);
  });

  it("corrects negative min Y: centered model at origin", () => {
    // e.g. model extends from -0.5 to 0.5 in Y, position.y=0
    const result = computeFloorClamp(makeBox3(-0.5), 0);
    assert.equal(result, 0.5);
  });

  it("corrects negative min Y: offset origin", () => {
    // model at position.y=1, extends from 0.2 to 1.8 in world Y → min 0.2 above floor already
    // now test model below: position.y=1, extends from -1 to 1 in world Y
    const result = computeFloorClamp(makeBox3(-1), 1);
    assert.equal(result, 2);
  });

  it("returns null for non-finite min Y", () => {
    assert.equal(computeFloorClamp({ min: { y: NaN }, isEmpty: () => false }, 1), null);
    assert.equal(computeFloorClamp({ min: { y: Infinity }, isEmpty: () => false }, 1), null);
  });
});

describe("yaw/direction conversion", () => {
  it("yawDegreesToDirection(0) faces -Z, matching the default spawn direction", () => {
    const direction = yawDegreesToDirection(0);
    assert.equal(direction[0], 0);
    assert.equal(direction[1], 0);
    assert.equal(direction[2], -1);
  });

  it("yawDegreesToDirection(90) faces +X", () => {
    const direction = yawDegreesToDirection(90);
    assert.equal(direction[0], 1);
    assert.equal(direction[1], 0);
    assert.ok(Math.abs(direction[2]) < 1e-9);
  });

  it("directionToYawDegrees is the inverse of yawDegreesToDirection", () => {
    for (const yaw of [0, 45, 90, 135, 180, -90, -45]) {
      const direction = yawDegreesToDirection(yaw);
      assert.equal(directionToYawDegrees(direction), Math.round(yaw));
    }
  });
});
