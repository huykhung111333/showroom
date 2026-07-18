import sharp from "sharp";
import { ApiError } from "../middleware/errors.js";

export const AVATAR_MAX_INPUT_BYTES = 5 * 1024 * 1024;
export const AVATAR_MAX_DIMENSION = 512;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);
const MAX_INPUT_PIXELS = 40_000_000;

export async function normalizeAvatarImage(input) {
  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw invalidAvatar("EMPTY_IMAGE");
  }
  if (input.length > AVATAR_MAX_INPUT_BYTES) {
    throw invalidAvatar("IMAGE_TOO_LARGE");
  }

  try {
    const pipeline = sharp(input, {
      failOn: "warning",
      limitInputPixels: MAX_INPUT_PIXELS,
      animated: false,
    });
    const metadata = await pipeline.metadata();
    if (!ALLOWED_FORMATS.has(metadata.format) || (metadata.pages ?? 1) !== 1) {
      throw invalidAvatar("UNSUPPORTED_IMAGE_TYPE");
    }

    const output = await pipeline
      .rotate()
      .resize({
        width: AVATAR_MAX_DIMENSION,
        height: AVATAR_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
    const outputMetadata = await sharp(output).metadata();
    if (
      outputMetadata.format !== "webp" ||
      outputMetadata.width > AVATAR_MAX_DIMENSION ||
      outputMetadata.height > AVATAR_MAX_DIMENSION
    ) {
      throw invalidAvatar("IMAGE_PROCESSING_FAILED");
    }
    return output;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalidAvatar("INVALID_IMAGE");
  }
}

function invalidAvatar(code) {
  return new ApiError(400, "Invalid avatar image", { code });
}
