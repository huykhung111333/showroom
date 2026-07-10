import { Vector3 } from "three";

// Shared camera-transition engine for hotspot focus, used by both the viewer
// (CameraFocusController) and the editor preview (HotspotPreviewCamera). Each
// preset traces a genuinely different path so the dropdown means something; the
// easing table controls the timing curve. `sample` writes into caller-provided
// output vectors so it allocates nothing per frame.

const BACK_C1 = 1.70158;
const BACK_C3 = BACK_C1 + 1;

const EASINGS = {
  linear: (t) => t,
  smooth: (t) => 1 - Math.pow(1 - t, 3), // cubic ease-out (the historical default)
  ease_out: (t) => 1 - Math.pow(1 - t, 2), // quad ease-out, gentler
  back: easeOutBack,
};

export const TRANSITION_PRESETS = ["smooth_orbit", "dolly_in", "fly_in", "cut"];

export function resolveEasing(easingId) {
  return EASINGS[easingId] ?? EASINGS.smooth;
}

export function resolveTransition(preset, easingId) {
  const kind = TRANSITION_PRESETS.includes(preset) ? preset : "smooth_orbit";
  const ease = resolveEasing(easingId);

  // Per-transition scratch reused every frame (one transition is active at a
  // time, and each controller owns its own resolveTransition instance).
  const startOffset = new Vector3();
  const endOffset = new Vector3();
  const dir = new Vector3();
  const na = new Vector3();
  const nb = new Vector3();

  function sample(t, ctx, outPos, outLook) {
    const { startPos, startLook, targetPos, targetLook } = ctx;

    if (kind === "cut") {
      outPos.copy(targetPos);
      outLook.copy(targetLook);
      return;
    }

    const e = ease(t);
    outLook.copy(startLook).lerp(targetLook, e);

    if (kind === "dolly_in") {
      // Straight dolly along the chord toward the subject.
      outPos.copy(startPos).lerp(targetPos, e);
      return;
    }

    if (kind === "fly_in") {
      // Straight path with a slight overshoot on arrival.
      outPos.copy(startPos).lerp(targetPos, easeOutBack(e));
      return;
    }

    // smooth_orbit: arc around the target pivot — slerp the offset direction and
    // lerp the radius, so the camera curves around the subject instead of
    // cutting through it.
    startOffset.copy(startPos).sub(targetLook);
    endOffset.copy(targetPos).sub(targetLook);
    const r0 = startOffset.length();
    const r1 = endOffset.length();
    slerpDirections(startOffset, endOffset, e, dir, na, nb);
    outPos.copy(targetLook).addScaledVector(dir, r0 + (r1 - r0) * e);
  }

  return { preset: kind, sample };
}

function easeOutBack(t) {
  return 1 + BACK_C3 * Math.pow(t - 1, 3) + BACK_C1 * Math.pow(t - 1, 2);
}

function slerpDirections(a, b, t, out, na, nb) {
  na.copy(a).normalize();
  nb.copy(b).normalize();
  const dot = Math.min(1, Math.max(-1, na.dot(nb)));
  const theta = Math.acos(dot);
  if (theta < 1e-4) {
    out.copy(nb);
    return;
  }
  const sinTheta = Math.sin(theta);
  const w0 = Math.sin((1 - t) * theta) / sinTheta;
  const w1 = Math.sin(t * theta) / sinTheta;
  out.copy(na).multiplyScalar(w0).addScaledVector(nb, w1);
}
