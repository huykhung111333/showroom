import { ApiError } from "../middleware/errors.js";
import { assertReadyAsset } from "./assetService.js";
import { storageProvider } from "./storageProvider.js";

export const productConfigInclude = {
  modelAsset: true,
  hotspots: { orderBy: { createdAt: "asc" } },
  tourSteps: { orderBy: { order: "asc" } },
  colors: { orderBy: { createdAt: "asc" } },
  materials: { orderBy: { createdAt: "asc" } },
};

export function serializeProduct(req, product) {
  const { modelAsset, ...productFields } = product;
  const modelKey = modelAsset?.key ?? (product.modelUrl || null);
  return {
    ...productFields,
    modelKey,
    modelUrl: modelKey ? storageProvider.resolvePublicUrl(modelKey, req) : null,
    modelAsset: modelAsset
      ? {
          id: modelAsset.id,
          key: modelAsset.key,
          kind: modelAsset.kind,
          status: modelAsset.status,
          validationErrors: modelAsset.validationErrors,
          lastValidatedAt: modelAsset.lastValidatedAt,
        }
      : null,
  };
}

export function assertProductCanBePublished(product) {
  const errors = [];

  const assetError = assertReadyAsset(product.modelAsset, "MODEL", "model");
  if (assetError) errors.push(assetError);

  requireRecords(product.colors, "at least one color", errors);
  requireRecords(product.materials, "at least one material", errors);
  requireRecords(product.hotspots, "at least one hotspot", errors);
  requireRecords(product.tourSteps, "at least one tour step", errors);

  validateDefaultId(product.defaultColorId, product.colors, "defaultColorId", errors);
  validateDefaultId(
    product.defaultMaterialId,
    product.materials,
    "defaultMaterialId",
    errors,
  );

  const hotspotIds = new Set(product.hotspots.map((hotspot) => hotspot.id));
  for (const step of product.tourSteps) {
    if (step.hotspotId && !hotspotIds.has(step.hotspotId)) {
      errors.push(
        `tour step "${step.id}" references a hotspot outside this product`,
      );
    }
  }

  if (errors.length > 0) {
    throw new ApiError(400, `Product cannot be published: ${errors.join("; ")}`, {
      validationErrors: errors,
    });
  }
}

function requireRecords(records, message, errors) {
  if (!Array.isArray(records) || records.length === 0) {
    errors.push(message);
  }
}

function validateDefaultId(defaultId, records, fieldName, errors) {
  if (!defaultId || !records.some((record) => record.id === defaultId)) {
    errors.push(`${fieldName} must reference a variant in this product`);
  }
}
