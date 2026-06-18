import { assertReadyAsset } from "./assetService.js";
import { ApiError } from "../middleware/errors.js";
import { storageProvider } from "./storageProvider.js";

const DEFAULT_ENVIRONMENT_LOOK = {
  environmentIntensity: 1,
  backgroundMode: "color",
  backgroundColor: "#f2f0eb",
  backgroundBlurriness: 0.35,
};

export function serializeEnvironment(req, environment, { admin = false } = {}) {
  const { hdrAsset, ...environmentFields } = environment;
  const hdrKey = hdrAsset?.key ?? environment.hdrUrl;
  return {
    ...environmentFields,
    environmentIntensity:
      environment.environmentIntensity ?? DEFAULT_ENVIRONMENT_LOOK.environmentIntensity,
    backgroundMode:
      environment.backgroundMode ?? DEFAULT_ENVIRONMENT_LOOK.backgroundMode,
    backgroundColor:
      environment.backgroundColor ?? DEFAULT_ENVIRONMENT_LOOK.backgroundColor,
    backgroundBlurriness:
      environment.backgroundBlurriness ?? DEFAULT_ENVIRONMENT_LOOK.backgroundBlurriness,
    ...(admin
      ? {
          hdrKey,
          hdrAsset: hdrAsset
            ? {
                id: hdrAsset.id,
                key: hdrAsset.key,
                kind: hdrAsset.kind,
                status: hdrAsset.status,
                validationErrors: hdrAsset.validationErrors,
                lastValidatedAt: hdrAsset.lastValidatedAt,
              }
            : null,
        }
      : {}),
    hdrUrl: storageProvider.resolvePublicUrl(hdrKey, req),
  };
}

export async function setDefaultEnvironment(tx, environmentId) {
  const environment = await tx.environment.findUnique({
    where: { id: environmentId },
    include: { hdrAsset: true },
  });
  const assetError = assertReadyAsset(environment?.hdrAsset, "HDR", "HDR");
  if (assetError) throw new ApiError(400, `Environment cannot be default: ${assetError}`);
  await tx.environment.updateMany({
    where: { isDefault: true, id: { not: environmentId } },
    data: { isDefault: false },
  });
  await tx.environment.update({
    where: { id: environmentId },
    data: { isDefault: true },
  });
}
