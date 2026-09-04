import path from "node:path";
import { ApiError } from "../middleware/errors.js";

export const ASSET_RULES = {
  MODEL: {
    extensions: [".glb", ".gltf"],
    contentTypes: {
      ".glb": ["model/gltf-binary", "application/octet-stream"],
      ".gltf": ["model/gltf+json", "application/json"],
    },
  },
  HDR: {
    extensions: [".hdr"],
    contentTypes: {
      ".hdr": ["image/vnd.radiance", "application/octet-stream"],
    },
  },
  IMAGE: {
    extensions: [".png", ".jpg", ".jpeg", ".webp"],
    contentTypes: {
      ".png": ["image/png"],
      ".jpg": ["image/jpeg"],
      ".jpeg": ["image/jpeg"],
      ".webp": ["image/webp"],
    },
  },
  OTHER: {
    extensions: null,
    contentTypes: null,
  },
};

const RESERVED_NON_ASSET_PREFIXES = [
  "public/previews/",
  "user-content/avatar-uploads/",
  "user-content/avatars/",
];

export function isSystemPreviewArtifactKey(key) {
  return typeof key === "string" && key.startsWith("public/previews/");
}

export function isAssetStorageKeyAllowed(key) {
  return typeof key === "string"
    && !RESERVED_NON_ASSET_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function validateUploadDeclaration({
  key,
  kind,
  filename,
  declaredSizeBytes,
  declaredContentType,
  maxSizeBytes,
}) {
  if (!isAssetStorageKeyAllowed(key)) {
    throw new ApiError(400, "Asset key uses a reserved non-Asset namespace");
  }
  const extension = path.extname(key).toLowerCase();
  const filenameExtension = path.extname(filename).toLowerCase();
  const rules = ASSET_RULES[kind];

  if (rules.extensions && !rules.extensions.includes(extension)) {
    throw new ApiError(400, `${kind} assets must use: ${rules.extensions.join(", ")}`);
  }
  if (filenameExtension !== extension) {
    throw new ApiError(400, "Filename extension must match the requested asset key");
  }
  if (declaredSizeBytes > maxSizeBytes) {
    throw new ApiError(413, `${kind} asset exceeds the configured size limit`);
  }

  const allowedTypes = rules.contentTypes?.[extension];
  if (allowedTypes && !allowedTypes.includes(declaredContentType)) {
    throw new ApiError(400, `Content-Type is not allowed for ${extension}`);
  }

  return { extension };
}

export function expectedContentTypes(kind, extension) {
  return ASSET_RULES[kind]?.contentTypes?.[extension] ?? null;
}
