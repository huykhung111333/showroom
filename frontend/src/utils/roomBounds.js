export const ROOM_BOUNDS = {
  minX: -4.5,
  maxX: 4.5,
  minZ: -4.5,
  maxZ: 4.5,
};

export function clampToRoomBounds(position) {
  position.x = Math.min(Math.max(position.x, ROOM_BOUNDS.minX), ROOM_BOUNDS.maxX);
  position.z = Math.min(Math.max(position.z, ROOM_BOUNDS.minZ), ROOM_BOUNDS.maxZ);

  return position;
}
