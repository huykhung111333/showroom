// Pure, React-free helpers extracted from ShowroomEditorPage.jsx (T21, first
// incremental split). No component state, no DOM/WebGL/three-instance side
// effects — just deterministic transforms, so they are unit-testable in
// isolation and can be reused without importing the 4.5k-line editor module.
import { normalizeSpawnDirection } from "../showroom-v2/roomGeometry.js";

export const MIN_PLACEMENT_SCALE = 0.01;

export function isValidPlacementScale(value) {
  return Array.isArray(value)
    && value.length === 3
    && value.every((component) => Number.isFinite(component) && component >= MIN_PLACEMENT_SCALE);
}

export function publishActionLabelKey(status) {
  return ["PUBLISHED", "UNLISTED"].includes(status) ? "shell.updatePublished" : "shell.publish";
}

/** Round a transform component to 4 decimals (kills float noise in the UI/JSON). */
export function roundTransform(value) {
  return Number(value.toFixed(4));
}

/** Yaw (radians) for a spawn/facing direction vector. */
export function directionToYaw(direction) {
  const normalized = normalizeSpawnDirection(direction);
  return Math.atan2(normalized[0], -normalized[2]);
}

/** Stable identity key for a placement's model source. */
export function placementModelKey(placement) {
  return placement?.modelUrl || placement?.asset?.publicUrl || placement?.assetId || "";
}

/** Human-readable "x, y, z" summary of a vector, 2 decimals, tolerant of junk. */
export function formatVectorSummary(value) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  return vector.map((number) => Number(number ?? 0).toFixed(2)).join(", ");
}

/** Return value if it is a 3-tuple, else the fallback. */
export function vec3OrDefault(value, fallback) {
  return Array.isArray(value) && value.length === 3 ? value : fallback;
}

/** Immutably replace (or append) an asset by id. */
export function upsertAsset(assets, asset) {
  return [...assets.filter((item) => item.id !== asset.id), asset];
}

/** localStorage key for a showroom's editor recovery snapshot. */
export function recoveryKey(showroomId) {
  return `showroom-editor-recovery:${showroomId}`;
}
