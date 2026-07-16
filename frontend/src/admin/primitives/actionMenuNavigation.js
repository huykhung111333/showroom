// Pure roving-focus index math for ActionMenu, kept framework-free so it's
// unit-testable without a DOM rendering environment — this project has none
// (test:unit is plain node --test; see frontend/src/canvas/hotspotSchema.js
// for the established "extract pure logic, keep JSX thin" pattern this mirrors).

// `disabled` is a boolean[] the same length as the item list — a disabled
// item is unfocusable (native button `disabled`), so it must never be a
// navigation target or the roving focus can get permanently stuck on it.
export function nextMenuItemIndex(currentIndex, key, itemCount, disabled = []) {
  const enabledIndexes = [];
  for (let i = 0; i < itemCount; i += 1) {
    if (!disabled[i]) enabledIndexes.push(i);
  }
  if (enabledIndexes.length === 0) return -1;

  const currentEnabledPosition = enabledIndexes.indexOf(currentIndex);

  if (key === "Home") return enabledIndexes[0];
  if (key === "End") return enabledIndexes[enabledIndexes.length - 1];
  if (key === "ArrowDown") {
    if (currentEnabledPosition < 0) return enabledIndexes[0];
    return enabledIndexes[(currentEnabledPosition + 1) % enabledIndexes.length];
  }
  if (key === "ArrowUp") {
    if (currentEnabledPosition < 0) return enabledIndexes[enabledIndexes.length - 1];
    return enabledIndexes[(currentEnabledPosition - 1 + enabledIndexes.length) % enabledIndexes.length];
  }
  return currentIndex;
}
