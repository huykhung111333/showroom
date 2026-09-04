import { DoubleSide, Mesh, Vector3 } from "three";

const DOWN = new Vector3(0, -1, 0);

// Room instances keep their public raycast handlers disabled so they cannot
// steal product or hotspot events. These helpers explicitly call Three's
// native mesh raycast only for private collision queries.
export function findRoomHit(root, raycaster, origin, direction, far) {
  raycaster.set(origin, direction);
  raycaster.far = far;
  const intersections = [];
  root?.updateWorldMatrix?.(true, true);
  root?.traverse((object) => {
    if (!isRoomCollisionMesh(object)) return;
    raycastTwoSided(object, raycaster, intersections);
  });
  intersections.sort((left, right) => left.distance - right.distance);
  return intersections[0] ?? null;
}

export function findHighestRoomSupportY({ minY, points, raycaster, roomRoot }) {
  if (!roomRoot || !Number.isFinite(minY) || !Array.isArray(points)) return null;
  let highest = null;
  const origin = new Vector3();
  for (const point of points) {
    if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
    origin.set(point[0], minY + 0.02, point[1]);
    const hit = findRoomHit(roomRoot, raycaster, origin, DOWN, 100);
    if (!hit || hit.point.y > minY + 0.002) continue;
    highest = highest == null ? hit.point.y : Math.max(highest, hit.point.y);
  }
  return highest;
}

function raycastTwoSided(mesh, raycaster, intersections) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const originalSides = materials.map((material) => material?.side);
  try {
    materials.forEach((material) => { if (material) material.side = DoubleSide; });
    Mesh.prototype.raycast.call(mesh, raycaster, intersections);
  } finally {
    materials.forEach((material, index) => { if (material) material.side = originalSides[index]; });
  }
}

function isRoomCollisionMesh(object) {
  if (!object?.isMesh || object.visible === false) return false;
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  return materials.some((material) => material && material.transparent !== true && Number(material.opacity ?? 1) >= 0.99 && Number(material.transmission ?? 0) === 0);
}
