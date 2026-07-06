import { Vector3 } from "three";

const DEFAULT_POSITION = [0, 0, 0];
const DEFAULT_NORMAL = [0, 1, 0];

export function normalizeVector3Array(value, fallback = DEFAULT_POSITION) {
  if (!Array.isArray(value) || value.length !== 3) return [...fallback];
  const next = value.map(Number);
  return next.every(Number.isFinite) ? next : [...fallback];
}

export function createFloorAnchor({ position, normal = DEFAULT_NORMAL }) {
  const worldPosition = normalizeVector3Array(position);
  const worldNormal = normalizeVector3Array(normal, DEFAULT_NORMAL);
  return {
    type: "floor",
    worldPosition,
    worldNormal,
  };
}

export function createMeshSurfaceAnchor({ faceIndex = null, materialName = null, normal, object, point }) {
  const worldPosition = normalizeVector3Array(point);
  const worldNormal = normalizeVector3Array(normal, DEFAULT_NORMAL);
  const localPosition = object?.worldToLocal
    ? object.worldToLocal(new Vector3(...worldPosition)).toArray()
    : worldPosition;
  const localNormal = normalizeLocalNormal(object, worldNormal);
  return {
    type: "mesh_surface",
    objectPath: getObjectPath(object),
    objectName: object?.name || null,
    objectUuid: object?.uuid || null,
    materialName,
    faceIndex: Number.isInteger(faceIndex) ? faceIndex : null,
    localPosition,
    localNormal,
    worldPosition,
    worldNormal,
  };
}

export function resolveHotspotAnchor(hotspot, root) {
  const marker = hotspot?.marker ?? {};
  const anchor = marker.anchor;
  const fallbackPosition = normalizeVector3Array(
    marker.position ?? hotspot?.markerPosition ?? hotspot?.position,
  );
  const fallbackNormal = normalizeVector3Array(marker.normal ?? anchor?.worldNormal, DEFAULT_NORMAL);

  if (!anchor || anchor.type === "floor") {
    return {
      position: normalizeVector3Array(anchor?.worldPosition ?? fallbackPosition),
      normal: normalizeVector3Array(anchor?.worldNormal ?? fallbackNormal, DEFAULT_NORMAL),
      resolved: true,
      reason: anchor?.type === "floor" ? "floor" : "legacy",
      type: anchor?.type ?? marker.anchorMode ?? "legacy",
    };
  }

  if (anchor.type !== "mesh_surface") {
    return {
      position: fallbackPosition,
      normal: fallbackNormal,
      resolved: false,
      reason: "unsupported_anchor",
      type: anchor.type,
    };
  }

  const object = findAnchorObject(root, anchor);
  if (!object) {
    return {
      position: normalizeVector3Array(anchor.worldPosition ?? fallbackPosition),
      normal: normalizeVector3Array(anchor.worldNormal ?? fallbackNormal, DEFAULT_NORMAL),
      resolved: false,
      reason: "object_not_found",
      type: anchor.type,
    };
  }

  const localPosition = normalizeVector3Array(anchor.localPosition, fallbackPosition);
  const worldPosition = object.localToWorld(new Vector3(...localPosition)).toArray();
  const localNormal = normalizeVector3Array(anchor.localNormal, DEFAULT_NORMAL);
  const worldNormal = new Vector3(...localNormal).transformDirection(object.matrixWorld).toArray();
  return {
    position: worldPosition,
    normal: worldNormal,
    resolved: true,
    reason: "resolved",
    type: anchor.type,
    object,
  };
}

export function getAnchorLabel(hotspot, status = null) {
  const anchorType = hotspot?.marker?.anchor?.type ?? hotspot?.marker?.anchorMode ?? "legacy";
  if (status && status.resolved === false) return "Fallback";
  if (anchorType === "floor") return "Floor";
  if (anchorType === "mesh_surface" || anchorType === "surface") return "Surface";
  return "Legacy";
}

function normalizeLocalNormal(object, worldNormal) {
  if (!object?.matrixWorld) return normalizeVector3Array(worldNormal, DEFAULT_NORMAL);
  const world = new Vector3(...normalizeVector3Array(worldNormal, DEFAULT_NORMAL));
  const origin = new Vector3(0, 0, 0);
  const endpoint = world.clone();
  object.worldToLocal(origin);
  object.worldToLocal(endpoint);
  return endpoint.sub(origin).normalize().toArray();
}

function getObjectPath(object) {
  if (!object) return null;
  const parts = [];
  let current = object;
  while (current && current.type !== "Scene") {
    const parent = current.parent;
    const index = parent?.children ? parent.children.indexOf(current) : -1;
    const name = current.name || current.type || "Object3D";
    parts.push(`${name}[${index}]`);
    current = parent;
  }
  return parts.reverse().join("/");
}

function findAnchorObject(root, anchor) {
  if (!root || !anchor) return null;
  const candidates = [];
  root.traverse?.((object) => {
    if (anchor.objectUuid && object.uuid === anchor.objectUuid) candidates.push(object);
    else if (anchor.objectPath && getObjectPath(object) === anchor.objectPath) candidates.push(object);
    else if (anchor.objectName && object.name === anchor.objectName) candidates.push(object);
  });
  return candidates[0] ?? null;
}
