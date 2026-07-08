export const CANVAS_TOOLS = Object.freeze({
  SELECT: "select",
  MOVE: "move",
  ROTATE: "rotate",
  SCALE: "scale",
  CAMERA: "camera",
});

export const TRANSFORM_TOOL_MODES = Object.freeze({
  [CANVAS_TOOLS.MOVE]: "translate",
  [CANVAS_TOOLS.ROTATE]: "rotate",
  [CANVAS_TOOLS.SCALE]: "scale",
});

export const POINTER_CLICK_THRESHOLD_PX = 5;
export const HIT_PROXY_PADDING = 0.16;

export function isTypingTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tagName = typeof target.tagName === "string" ? target.tagName.toLowerCase() : "";
  return tagName === "input" || tagName === "textarea" || tagName === "select" || Boolean(target.isContentEditable);
}

export function resolveCanvasShortcut(eventLike, context = {}) {
  if (!eventLike || eventLike.altKey || eventLike.ctrlKey || eventLike.metaKey) return null;
  if (isTypingTarget(eventLike.target)) return null;
  const key = String(eventLike.key || "").toLowerCase();
  const code = eventLike.code || "";
  const cameraNavigationActive = Boolean(context.cameraNavigationActive);

  if (key === "escape") return { action: "escape" };
  if (key === "f") return { action: "focus" };
  if (key === "v") return { action: "tool", tool: CANVAS_TOOLS.SELECT };
  if (key === "c") return { action: "tool", tool: CANVAS_TOOLS.CAMERA };
  if (!cameraNavigationActive) {
    if (key === "w") return { action: "tool", tool: CANVAS_TOOLS.MOVE };
    if (key === "e") return { action: "tool", tool: CANVAS_TOOLS.ROTATE };
    if (key === "r") return { action: "tool", tool: CANVAS_TOOLS.SCALE };
  }
  if (cameraNavigationActive && ["KeyW", "KeyA", "KeyS", "KeyD"].includes(code)) {
    return { action: "camera-key", code };
  }
  return null;
}

export function classifyPointerIntent(pointerDown, pointerUp, options = {}) {
  if (!pointerDown || !pointerUp) return "unknown";
  const threshold = options.thresholdPx ?? POINTER_CLICK_THRESHOLD_PX;
  const dx = Number(pointerUp.clientX ?? 0) - Number(pointerDown.clientX ?? 0);
  const dy = Number(pointerUp.clientY ?? 0) - Number(pointerDown.clientY ?? 0);
  const moved = Math.hypot(dx, dy) > threshold;
  if (pointerDown.button === 1 || pointerDown.spaceKey || pointerDown.altKey || pointerDown.rightMouse || pointerDown.cameraTool) {
    return moved ? "camera-drag" : "camera-click";
  }
  if (pointerDown.button === 2) return "camera-drag";
  if (moved) return "drag";
  return pointerDown.targetType === "background" ? "background-click" : "target-click";
}

export function shouldClearSelectionFromPointer(pointerDown, pointerUp, options = {}) {
  return classifyPointerIntent(pointerDown, pointerUp, options) === "background-click";
}

// A placement's manual bounds override (see ShowroomEditorPage's "Bounding
// box" inspector section) always wins over the auto-detected bounds — it
// exists specifically for models whose file contains hidden geometry that
// makes the auto-computed box bigger than what's actually visible.
export function resolvePlacementBounds(placement, autoBounds) {
  return placement?.overrides?.boundsOverride ?? autoBounds ?? null;
}

export function createPaddedBounds(bounds, padding = HIT_PROXY_PADDING) {
  const size = sanitizeVec3(bounds?.size, [1.2, 1.8, 1.2]).map((value) => Math.max(0.08, value + padding * 2));
  const center = sanitizeVec3(bounds?.center, [0, size[1] / 2, 0]);
  return { center, size };
}

// Placement's onBounds callback identity changes on every render (see
// Placement in ShowroomV2Scene.jsx), which re-fires Model/ImagePlane's
// bounds-reporting effect on any re-render, not just when bounds actually
// change. Without a value comparison here, that effect writes a fresh
// object reference every time, which changes the `bounds` prop identity,
// which re-renders Placement, which creates a new closure — an infinite
// loop. This lets the caller skip the state write once values settle.
export function boundsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return arraysEqual(a.center, b.center) && arraysEqual(a.size, b.size);
}

function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

// Padded hit-proxy boxes (see createPaddedBounds) can overlap when placements
// sit close together, so a click can land on a neighbor's proxy instead of
// the model actually under the cursor. `intersections` is the full sorted
// hit list R3F already computes for the click (nearest first); this just
// extracts the distinct placements whose proxy the ray actually crossed, so
// the caller can disambiguate with a precise raycast only when there's more
// than one candidate.
export function getOverlappingPlacementCandidates(intersections) {
  if (!Array.isArray(intersections)) return [];
  const seen = new Set();
  const ordered = [];
  for (const hit of intersections) {
    const userData = hit?.object?.userData;
    const placementId = userData?.placementId;
    if (!userData?.placementHitProxy || !placementId || seen.has(placementId)) continue;
    seen.add(placementId);
    ordered.push(placementId);
  }
  return ordered;
}

function sanitizeVec3(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3) return fallback;
  return value.map((item, index) => {
    const number = Number(item);
    return Number.isFinite(number) ? number : fallback[index];
  });
}
