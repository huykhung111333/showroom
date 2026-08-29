import { Euler, Matrix4, Vector3 } from "three";

export const DEFAULT_PRODUCT_EXPERIENCE_TRANSFORM = Object.freeze({
  groundingMode: "manual",
  position: Object.freeze([0, 0, 0]),
  rotation: Object.freeze([0, 0, 0]),
  scale: Object.freeze([1, 1, 1]),
});

export function normalizeProductExperienceTransform(value) {
  return {
    groundingMode: value?.groundingMode === "auto" ? "auto" : "manual",
    position: vector3(value?.position, DEFAULT_PRODUCT_EXPERIENCE_TRANSFORM.position),
    rotation: vector3(value?.rotation, DEFAULT_PRODUCT_EXPERIENCE_TRANSFORM.rotation),
    scale: vector3(value?.scale, DEFAULT_PRODUCT_EXPERIENCE_TRANSFORM.scale),
  };
}

// `position.y` remains an author-controlled lift in auto mode. The runtime
// supplies baseMinY from the actual, scaled/rotated product geometry and
// supportY from the room collision mesh, so assets of different proportions
// land on the same surface without a hard-coded height.
export function resolveGroundedProductPosition({ baseMinY, supportY, transform }) {
  const normalized = normalizeProductExperienceTransform(transform);
  if (normalized.groundingMode !== "auto" || !Number.isFinite(baseMinY) || !Number.isFinite(supportY)) {
    return normalized.position;
  }
  const contactOffset = Number((supportY - baseMinY + 0.002).toFixed(6));
  return [
    normalized.position[0],
    Number((contactOffset + normalized.position[1]).toFixed(6)),
    normalized.position[2],
  ];
}

export function transformProductFrame(frame, value) {
  if (!frame?.center || !frame?.size) return frame;
  const transform = normalizeProductExperienceTransform(value);
  const rotation = new Matrix4().makeRotationFromEuler(new Euler(...transform.rotation));
  const center = new Vector3(...frame.center)
    .multiply(new Vector3(...transform.scale))
    .applyMatrix4(rotation)
    .add(new Vector3(...transform.position));
  const e = rotation.elements;
  const scaledSize = new Vector3(...frame.size).multiply(new Vector3(...transform.scale));
  const size = [
    Math.abs(e[0]) * scaledSize.x + Math.abs(e[4]) * scaledSize.y + Math.abs(e[8]) * scaledSize.z,
    Math.abs(e[1]) * scaledSize.x + Math.abs(e[5]) * scaledSize.y + Math.abs(e[9]) * scaledSize.z,
    Math.abs(e[2]) * scaledSize.x + Math.abs(e[6]) * scaledSize.y + Math.abs(e[10]) * scaledSize.z,
  ];
  return { ...frame, center: center.toArray(), size };
}

function vector3(value, fallback) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
    ? [...value]
    : [...fallback];
}
