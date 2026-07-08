// Pure derivation of a placement's "role" (Product / Decoration / Room shell)
// for the editor Inspector's role select. Extracted so this logic — in
// particular that IMAGE-kind placements are always decoration-only and can
// never be a Room shell — is unit-testable without mounting the Inspector
// component itself.
export function resolvePlacementRoleState(placement, { locked = false } = {}) {
  const isImagePlacement = placement?.asset?.kind === "IMAGE";
  const value = placement?.isRoomShell
    ? "ROOM_SHELL"
    : placement?.isInteractive === false
    ? "DECORATION"
    : "PRODUCT";
  const summaryKey = placement?.isRoomShell
    ? "roomShell"
    : isImagePlacement
    ? "image"
    : placement?.isInteractive === false
    ? "decoration"
    : "product";
  return {
    isImagePlacement,
    value,
    summaryKey,
    disabled: Boolean(locked) || isImagePlacement,
    canBeRoomShell: !isImagePlacement,
  };
}
