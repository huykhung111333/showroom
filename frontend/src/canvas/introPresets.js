import * as THREE from "three";

export const INTRO_EASINGS = {
  smooth: {
    labelKey: "introPanel.easings.smooth",
    fn: (t) => 1 - Math.pow(1 - t, 3),
  },
  ease_in_out: {
    labelKey: "introPanel.easings.easeInOut",
    fn: (t) => t < 0.5
      ? 4 * t * t * t
      : 1 - Math.pow(-2 * t + 2, 3) / 2,
  },
  cinematic: {
    labelKey: "introPanel.easings.cinematic",
    fn: (t) => 0.5 - Math.cos(Math.PI * t) / 2,
  },
  snappy: {
    labelKey: "introPanel.easings.snappy",
    fn: (t) => 1 - Math.pow(1 - t, 5),
  },
};

export const DIRECTION_OPTIONS = [
  { id: "front", labelKey: "introPanel.directions.front", angleDeg: 0 },
  { id: "right", labelKey: "introPanel.directions.right", angleDeg: 90 },
  { id: "back", labelKey: "introPanel.directions.back", angleDeg: 180 },
  { id: "left", labelKey: "introPanel.directions.left", angleDeg: -90 },
  { id: "custom", labelKey: "introPanel.directions.custom", angleDeg: 45 },
];

export const INTRO_PRESETS = {
  dolly_in: {
    labelKey: "introPanel.presets.dollyIn.label",
    descriptionKey: "introPanel.presets.dollyIn.description",
    durationMs: 2000,
    intensity: 1,
    easingId: "smooth",
    directionId: "front",
    startAngleDeg: 0,
    startHeightOffset: 0,
    distanceMultiplier: 2.8,
    getStartPos(endPos, target, options) {
      const dir = resolveDirection(endPos, target, options);
      const r = endPos.distanceTo(target);
      return target
        .clone()
        .addScaledVector(dir, r * options.distanceMultiplier * options.intensity)
        .add(new THREE.Vector3(0, options.startHeightOffset, 0));
    },
  },
  arc_reveal: {
    labelKey: "introPanel.presets.arcReveal.label",
    descriptionKey: "introPanel.presets.arcReveal.description",
    durationMs: 2200,
    intensity: 1,
    easingId: "smooth",
    directionId: "right",
    startAngleDeg: 110,
    startHeightOffset: 0,
    distanceMultiplier: 2.0,
    getStartPos(endPos, target, options) {
      const r = endPos.distanceTo(target) * options.distanceMultiplier * options.intensity;
      const a = resolveAngleRad(endPos, target, options);
      return new THREE.Vector3(
        target.x + Math.sin(a) * r,
        endPos.y + options.startHeightOffset,
        target.z + Math.cos(a) * r,
      );
    },
  },
  rise: {
    labelKey: "introPanel.presets.rise.label",
    descriptionKey: "introPanel.presets.rise.description",
    durationMs: 1800,
    intensity: 1,
    easingId: "smooth",
    directionId: "front",
    startAngleDeg: 0,
    startHeightOffset: -1.8,
    distanceMultiplier: 1.4,
    getStartPos(endPos, target, options) {
      const dir = resolveDirection(endPos, target, options);
      const r = endPos.distanceTo(target) * options.distanceMultiplier;
      return target.clone().addScaledVector(dir, r).add(new THREE.Vector3(
        0,
        options.startHeightOffset * options.intensity,
        0,
      ));
    },
  },
  zoom_burst: {
    labelKey: "introPanel.presets.zoomBurst.label",
    descriptionKey: "introPanel.presets.zoomBurst.description",
    durationMs: 1600,
    intensity: 1,
    easingId: "ease_in_out",
    directionId: "front",
    startAngleDeg: 0,
    startHeightOffset: 0,
    distanceMultiplier: 0.25,
    getStartPos(endPos, target, options) {
      const dir = resolveDirection(endPos, target, options);
      const r = endPos.distanceTo(target);
      const nearFactor = Math.max(0.08, options.distanceMultiplier / Math.max(options.intensity, 0.2));
      return target
        .clone()
        .addScaledVector(dir, r * nearFactor)
        .add(new THREE.Vector3(0, options.startHeightOffset, 0));
    },
  },
};

export const PRESET_IDS = Object.keys(INTRO_PRESETS);

export function createDefaultIntroConfig(presetId = "dolly_in") {
  const preset = INTRO_PRESETS[presetId] ?? INTRO_PRESETS.dolly_in;
  return {
    enabled: false,
    presetId,
    durationMs: preset.durationMs,
    intensity: preset.intensity,
    easingId: preset.easingId,
    directionId: preset.directionId,
    startAngleDeg: preset.startAngleDeg,
    startHeightOffset: preset.startHeightOffset,
    delayMs: 0,
    autoPlay: true,
  };
}

export function resolveIntroConfig(config) {
  const presetId = INTRO_PRESETS[config?.presetId] ? config.presetId : "dolly_in";
  const preset = INTRO_PRESETS[presetId];
  const directionId = DIRECTION_OPTIONS.some((option) => option.id === config?.directionId)
    ? config.directionId
    : preset.directionId;
  const direction = DIRECTION_OPTIONS.find((option) => option.id === directionId);
  const startAngleDeg = directionId === "custom"
    ? clampNumber(config?.startAngleDeg, -180, 180, preset.startAngleDeg)
    : direction.angleDeg;
  const easingId = INTRO_EASINGS[config?.easingId] ? config.easingId : preset.easingId;

  return {
    enabled: config?.enabled === true,
    presetId,
    durationMs: clampNumber(config?.durationMs, 800, 5000, preset.durationMs),
    intensity: clampNumber(config?.intensity, 0.25, 2.5, preset.intensity),
    easingId,
    easing: INTRO_EASINGS[easingId].fn,
    directionId,
    startAngleDeg,
    startHeightOffset: clampNumber(config?.startHeightOffset, -4, 4, preset.startHeightOffset),
    delayMs: clampNumber(config?.delayMs, 0, 2000, 0),
    autoPlay: config?.autoPlay !== false,
    distanceMultiplier: preset.distanceMultiplier,
    getStartPos: preset.getStartPos,
  };
}

function resolveDirection(endPos, target, options) {
  const angle = resolveAngleRad(endPos, target, options);
  return new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)).normalize();
}

function resolveAngleRad(endPos, target, options) {
  const base = Math.atan2(endPos.x - target.x, endPos.z - target.z);
  return base + THREE.MathUtils.degToRad(options.startAngleDeg);
}

function clampNumber(value, min, max, fallback) {
  const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
}
