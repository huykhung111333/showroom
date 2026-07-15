// Pure roving-focus index math for ActionMenu, kept framework-free so it's
// unit-testable without a DOM rendering environment — this project has none
// (test:unit is plain node --test; see frontend/src/canvas/hotspotSchema.js
// for the established "extract pure logic, keep JSX thin" pattern this mirrors).

export function nextMenuItemIndex(currentIndex, key, itemCount) {
  if (itemCount <= 0) return -1;
  if (key === "ArrowDown") return currentIndex < 0 ? 0 : (currentIndex + 1) % itemCount;
  if (key === "ArrowUp") return currentIndex < 0 ? itemCount - 1 : (currentIndex - 1 + itemCount) % itemCount;
  if (key === "Home") return 0;
  if (key === "End") return itemCount - 1;
  return currentIndex;
}
