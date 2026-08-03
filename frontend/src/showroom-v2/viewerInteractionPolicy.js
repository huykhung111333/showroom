export function isViewerProductPlacement(placement) {
  return Boolean(
    placement
      && placement.visible !== false
      && placement.isRoomShell !== true
      && placement.isInteractive !== false
      && placement.linkedProductId,
  );
}

