export const VIEWER_POINTER_DRAG_THRESHOLD_PX = Object.freeze({
  mouse: 6,
  pen: 6,
  touch: 10,
});

export function productPointerTarget(placementId) {
  return placementId ? `product:${placementId}` : null;
}

export function waypointPointerTarget(waypointId) {
  return waypointId ? `waypoint:${waypointId}` : null;
}

function finiteCoordinate(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function thresholdFor(pointerType, thresholds) {
  const key = pointerType === "touch" || pointerType === "pen" ? pointerType : "mouse";
  return thresholds[key];
}

export function createViewerPointerIntentTracker({
  thresholds = VIEWER_POINTER_DRAG_THRESHOLD_PX,
} = {}) {
  let active = null;
  let completed = null;

  function recordMove(event) {
    if (!active || active.pointerId !== Number(event?.pointerId ?? 1)) return;
    const dx = finiteCoordinate(event?.clientX) - active.startX;
    const dy = finiteCoordinate(event?.clientY) - active.startY;
    active.maxDistanceSquared = Math.max(active.maxDistanceSquared, dx * dx + dy * dy);
  }

  function reset() {
    active = null;
    completed = null;
  }

  return {
    begin(event, downTarget = null) {
      completed = null;
      if (event?.isPrimary === false || Number(event?.button ?? 0) !== 0) {
        active = null;
        return false;
      }
      const x = finiteCoordinate(event?.clientX);
      const y = finiteCoordinate(event?.clientY);
      const threshold = thresholdFor(event?.pointerType, thresholds);
      active = {
        downTarget: downTarget ?? null,
        maxDistanceSquared: 0,
        pointerId: Number(event?.pointerId ?? 1),
        startX: x,
        startY: y,
        thresholdSquared: threshold * threshold,
      };
      return true;
    },

    setDownTarget(pointerId, targetId) {
      if (!active || active.pointerId !== Number(pointerId ?? 1)) return;
      active.downTarget = targetId ?? null;
    },

    move(event) {
      recordMove(event);
    },

    end(event) {
      if (!active) return;
      if (active.pointerId !== Number(event?.pointerId ?? 1)) {
        reset();
        return;
      }
      recordMove(event);
      completed = {
        activatable: Boolean(active.downTarget) && active.maxDistanceSquared <= active.thresholdSquared,
        downTarget: active.downTarget,
      };
      active = null;
    },

    cancel(event) {
      if (!active || active.pointerId === Number(event?.pointerId ?? 1)) reset();
    },

    consumeActivation(upTarget) {
      const result = Boolean(
        completed?.activatable
          && completed.downTarget === upTarget,
      );
      completed = null;
      return result;
    },

    reset,
  };
}
