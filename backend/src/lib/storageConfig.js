import { z } from "zod";

const DEFAULT_LIMITS = {
  MODEL: 104857600,
  HDR: 157286400,
  IMAGE: 20971520,
  OTHER: 20971520,
};

const boundedInteger = (minimum, maximum, fallback) =>
  z.coerce.number().int().min(minimum).max(maximum).default(fallback);

const baseSchema = z.object({
  STORAGE_PROVIDER: z.enum(["local", "r2"]).default("local"),
  R2_PRESIGNED_UPLOAD_TTL_SECONDS: boundedInteger(60, 3600, 900),
  ASSET_MAX_MODEL_BYTES: boundedInteger(1, 5368709120, DEFAULT_LIMITS.MODEL),
  ASSET_MAX_HDR_BYTES: boundedInteger(1, 5368709120, DEFAULT_LIMITS.HDR),
  ASSET_MAX_IMAGE_BYTES: boundedInteger(1, 1073741824, DEFAULT_LIMITS.IMAGE),
  ASSET_MAX_OTHER_BYTES: boundedInteger(1, 1073741824, DEFAULT_LIMITS.OTHER),
});

const requiredR2String = z.string().trim().min(1);

export function parseStorageConfig(env = process.env) {
  const base = baseSchema.parse(env);
  const config = {
    provider: base.STORAGE_PROVIDER,
    presignedUploadTtlSeconds: base.R2_PRESIGNED_UPLOAD_TTL_SECONDS,
    maxBytesByKind: {
      MODEL: base.ASSET_MAX_MODEL_BYTES,
      HDR: base.ASSET_MAX_HDR_BYTES,
      IMAGE: base.ASSET_MAX_IMAGE_BYTES,
      OTHER: base.ASSET_MAX_OTHER_BYTES,
    },
  };

  if (config.provider === "r2") {
    const r2 = z
      .object({
        R2_ACCOUNT_ID: requiredR2String.regex(/^[A-Za-z0-9_-]+$/),
        R2_BUCKET_NAME: requiredR2String,
        R2_ACCESS_KEY_ID: requiredR2String,
        R2_SECRET_ACCESS_KEY: requiredR2String,
        R2_PUBLIC_BASE_URL: requiredR2String.url(),
      })
      .parse(env);
    config.r2 = {
      accountId: r2.R2_ACCOUNT_ID,
      bucketName: r2.R2_BUCKET_NAME,
      accessKeyId: r2.R2_ACCESS_KEY_ID,
      secretAccessKey: r2.R2_SECRET_ACCESS_KEY,
      publicBaseUrl: r2.R2_PUBLIC_BASE_URL.replace(/\/+$/, ""),
    };
  }

  return config;
}
