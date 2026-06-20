import * as THREE from "three";

export const INTRO_PRESETS = {
  dolly_in: {
    label: "Dolly In",
    description: "Camera lướt vào từ xa",
    durationMs: 2000,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    getStartPos(endPos, target) {
      const dir = endPos.clone().sub(target).normalize();
      const r   = endPos.distanceTo(target);
      return target.clone().addScaledVector(dir, r * 2.8);
    },
  },
  arc_reveal: {
    label: "Arc Reveal",
    description: "Quét từ bên hông vào",
    durationMs: 2200,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    getStartPos(endPos, target) {
      const r  = endPos.distanceTo(target) * 2.0;
      const dx = endPos.x - target.x;
      const dz = endPos.z - target.z;
      const a  = Math.atan2(dx, dz) + Math.PI * 0.6;
      return new THREE.Vector3(
        target.x + Math.sin(a) * r,
        endPos.y,
        target.z + Math.cos(a) * r,
      );
    },
  },
  rise: {
    label: "Rise",
    description: "Nâng từ dưới lên tầm mắt",
    durationMs: 1800,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    getStartPos(endPos, target) {
      const dir = endPos.clone().sub(target);
      dir.y -= 1.8;
      dir.multiplyScalar(1.4);
      return target.clone().add(dir);
    },
  },
  zoom_burst: {
    label: "Zoom Burst",
    description: "Kéo xa từ cực gần",
    durationMs: 1600,
    easing: (t) => t < 0.5
      ? 4 * t * t * t
      : 1 - Math.pow(-2 * t + 2, 3) / 2,
    getStartPos(endPos, target) {
      const dir = endPos.clone().sub(target).normalize();
      const r   = endPos.distanceTo(target);
      return target.clone().addScaledVector(dir, r * 0.25);
    },
  },
};

export const PRESET_IDS = Object.keys(INTRO_PRESETS);
