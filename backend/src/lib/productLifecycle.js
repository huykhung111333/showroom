import { ApiError } from "../middleware/errors.js";
import { assertReadyAsset } from "./assetService.js";
import { previewJobInclude } from "./assetPreviewService.js";
import { resolveContentVisual } from "./contentVisualService.js";
import { storageProvider } from "./storageProvider.js";

export const productConfigInclude = {
  modelAsset: { include: previewJobInclude },
  thumbnailAsset: true,
  publishedConfig: true,
  hotspots: { orderBy: { displayOrder: "asc" } },
  tourSteps: { orderBy: { order: "asc" } },
  colors: { orderBy: { createdAt: "asc" } },
  materials: { orderBy: { createdAt: "asc" } },
};

export function serializeProduct(req, product) {
  const { modelAsset, thumbnailAsset, publishedConfig, draft: _draft, ...productFields } = product;
  const modelKey = modelAsset?.key ?? (product.modelUrl || null);
  const visual = resolveContentVisual(req, { manualAsset: thumbnailAsset, sourceAsset: modelAsset });
  const snapshot = publishedConfig?.configSnapshot && typeof publishedConfig.configSnapshot === "object"
    ? publishedConfig.configSnapshot
    : null;
  return {
    ...productFields,
    colors: mergeVariantTargets(productFields.colors, snapshot?.colors),
    materials: mergeVariantTargets(productFields.materials, snapshot?.materials),
    publishedConfig: publishedConfig
      ? { configSnapshot: publishedConfig.configSnapshot, publishedAt: publishedConfig.publishedAt }
      : undefined,
    modelKey,
    modelUrl: modelKey ? storageProvider.resolvePublicUrl(modelKey, req) : null,
    thumbnailUrl: visual.url,
    visual,
    modelAsset: modelAsset
      ? {
          id: modelAsset.id,
          key: modelAsset.key,
          kind: modelAsset.kind,
          status: modelAsset.status,
          validationErrors: modelAsset.validationErrors,
          lastValidatedAt: modelAsset.lastValidatedAt,
          metadata: modelAsset.metadata?.modelComplexity
            ? { modelComplexity: modelAsset.metadata.modelComplexity }
            : null,
        }
      : null,
    thumbnailAsset: thumbnailAsset
      ? {
          id: thumbnailAsset.id,
          key: thumbnailAsset.key,
          kind: thumbnailAsset.kind,
          status: thumbnailAsset.status,
          validationErrors: thumbnailAsset.validationErrors,
          lastValidatedAt: thumbnailAsset.lastValidatedAt,
        }
      : null,
  };
}

function mergeVariantTargets(records, snapshotRecords) {
  if (!Array.isArray(records)) return records;
  if (!Array.isArray(snapshotRecords)) return records;
  const snapshotById = new Map(snapshotRecords.map((entry) => [entry?.id, entry]));
  return records.map((record) => {
    const snapshot = snapshotById.get(record.id);
    return {
      ...record,
      targetMaterialNames: Array.isArray(snapshot?.targetMaterialNames)
        ? snapshot.targetMaterialNames
        : [],
    };
  });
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
