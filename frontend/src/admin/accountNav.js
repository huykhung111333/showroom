/**
 * Filter sidebar nav items by the actor's permissions. Items with no
 * `anyPermission` are always shown; gated items appear when the actor holds at
 * least one of the listed permissions. UI gating is convenience only — the
 * backend remains the source of truth.
 */
export function visibleNavItems(navItems, permissions = []) {
  const held = new Set(permissions);
  return navItems.filter(
    (item) => !item.anyPermission || item.anyPermission.some((p) => held.has(p)),
  );
}
