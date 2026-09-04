import { createHash } from "node:crypto";
import { ApiError } from "../middleware/errors.js";

export const ASSET_PREVIEW_COMPOSITION_VERSION = "asset-preview-composition-v1";

export const ASSET_PREVIEW_CAMERA_MODES = [
  "AUTO_BOUNDS",
  "THREE_QUARTER_LEFT",
  "THREE_QUARTER_RIGHT",
];
export const ASSET_PREVIEW_BACKGROUND_MODES = [
  "AUTO_CONTRAST",
  "STUDIO_LIGHT",
  "STUDIO_NEUTRAL",
  "STUDIO_DARK",
];

const CAMERA_MODES = new Set(ASSET_PREVIEW_CAMERA_MODES);
const BACKGROUND_MODES = new Set(ASSET_PREVIEW_BACKGROUND_MODES);

export function createAssetPreviewRenderProfile(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "Preview composition profile is invalid");
  }
  const source = input;
  const version = source.version ?? ASSET_PREVIEW_COMPOSITION_VERSION;
  if (version !== ASSET_PREVIEW_COMPOSITION_VERSION) {
    throw new ApiError(400, "Preview composition version is invalid");
  }
  const cameraMode = source.camera?.mode ?? "AUTO_BOUNDS";
  if (!CAMERA_MODES.has(cameraMode)) throw new ApiError(400, "Preview camera mode is invalid");
  const backgroundMode = source.background?.mode ?? "AUTO_CONTRAST";
  if (!BACKGROUND_MODES.has(backgroundMode)) throw new ApiError(400, "Preview background mode is invalid");
  return {
    version,
    camera: { mode: cameraMode },
    background: { mode: backgroundMode },
  };
}

export function getAssetPreviewCompositionFingerprint(profile) {
  return createHash("sha256")
    .update(stableJson(createAssetPreviewRenderProfile(profile)))
    .digest("hex");
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
