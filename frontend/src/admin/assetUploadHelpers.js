export const CONTENT_TYPE_BY_EXTENSION = {
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".hdr": "image/vnd.radiance",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export function fileExtension(filename) {
  const dot = filename?.lastIndexOf(".") ?? -1;
  return dot >= 0 ? filename.slice(dot).toLowerCase() : "";
}

export function detectKindFromExt(ext) {
  if ([".glb", ".gltf"].includes(ext)) return "MODEL";
  if (ext === ".hdr") return "HDR";
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return "IMAGE";
  return "OTHER";
}

export function resolveContentType(file, extension) {
  return CONTENT_TYPE_BY_EXTENSION[extension] ?? file?.type ?? "application/octet-stream";
}

export function createShortId() {
  return globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10);
}

function stripExtension(value) {
  const ext = fileExtension(value);
  return ext ? value.slice(0, -ext.length) : value;
}

const COMBINING_DIACRITICS_PATTERN = "[\\u0300-\\u036f]";

export function sanitizeAssetStem(value) {
  return (value ?? "")
    .normalize("NFD")
    .replace(new RegExp(COMBINING_DIACRITICS_PATTERN, "g"), "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function buildAssetStorageKey(kind, filename, suffix = createShortId()) {
  const extension = fileExtension(filename);
  const stem = sanitizeAssetStem(stripExtension(filename)) || "asset";
  const uniqueName = `${stem}-${suffix}`;
  if (kind === "MODEL") return `models/${uniqueName}${extension || ".glb"}`;
  if (kind === "HDR") return `environments/${uniqueName}${extension || ".hdr"}`;
  if (kind === "IMAGE") return `images/${uniqueName}${extension || ""}`;
  return `public/${uniqueName}${extension || ""}`;
}

export function buildManualPreviewKey(asset, filename, suffix = createShortId()) {
  const extension = fileExtension(filename);
  const stem = sanitizeAssetStem(stripExtension(asset.metadata?.name || asset.key || asset.id)) || asset.id;
  return `images/${asset.id}-${stem}-preview-${suffix}${extension}`;
}
