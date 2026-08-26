/**
 * Translate a horizontal arrow key into the width delta for a panel edge.
 * The caller retains its own pointer behavior, bounds, storage, and styling.
 */
export function getPanelResizeKeyboardDelta({ side, key, step }) {
  if (side !== "left" && side !== "right") return null;
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const amount = Number(step);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const physicalDelta = key === "ArrowRight" ? amount : -amount;
  return side === "left" ? physicalDelta : -physicalDelta;
}
