import { isViewerProductPlacement } from "../viewerInteractionPolicy.js";

const CELL_SIZE = 12;

function positionOf(placement) {
  const position = placement?.position;
  return Array.isArray(position)
    ? [Number(position[0]) || 0, Number(position[2]) || 0]
    : [0, 0];
}

function cellCoordinate(value) {
  return Math.floor(value / CELL_SIZE);
}

function cellKey(x, z) {
  return `${x}:${z}`;
}

export function createViewerSpatialIndex(placements) {
  const cells = new Map();
  for (const placement of Array.isArray(placements) ? placements : []) {
    if (!isViewerProductPlacement(placement)) continue;
    const [x, z] = positionOf(placement);
    const key = cellKey(cellCoordinate(x), cellCoordinate(z));
    const cell = cells.get(key) ?? [];
    cell.push({ id: placement.id, x, z });
    cells.set(key, cell);
  }
  return { cells, cellSize: CELL_SIZE };
}

export function queryViewerSpatialIndex(index, position, radius = 12) {
  const [x, z] = Array.isArray(position) ? [Number(position[0]) || 0, Number(position[2]) || 0] : [0, 0];
  const radiusValue = Math.max(0, Number(radius) || 0);
  const cellSize = index?.cellSize ?? CELL_SIZE;
  const minX = Math.floor((x - radiusValue) / cellSize);
  const maxX = Math.floor((x + radiusValue) / cellSize);
  const minZ = Math.floor((z - radiusValue) / cellSize);
  const maxZ = Math.floor((z + radiusValue) / cellSize);
  const result = [];
  for (let cellX = minX; cellX <= maxX; cellX += 1) {
    for (let cellZ = minZ; cellZ <= maxZ; cellZ += 1) {
      for (const entry of index?.cells?.get(cellKey(cellX, cellZ)) ?? []) {
        if (Math.hypot(entry.x - x, entry.z - z) <= radiusValue) result.push(entry.id);
      }
    }
  }
  return result.sort();
}
