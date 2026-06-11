import { ApiError } from "../middleware/errors.js";
import { safeStorageKeySchema } from "../validation/productSchemas.js";
import { toStorageUrl } from "./storage.js";

export const productConfigInclude = {
  hotspots: { orderBy: { createdAt: "asc" } },
  tourSteps: { orderBy: { order: "asc" } },
  colors: { orderBy: { createdAt: "asc" } },
  materials: { orderBy: { createdAt: "asc" } },
};

export function serializeProduct(req, product) {
  return {
    ...product,
    modelKey: product.modelUrl,
    // Product records store relative asset keys in the database. API consumers
    // receive fully qualified public URLs so the frontend stays storage-agnostic.
    modelUrl: toStorageUrl(req, product.modelUrl),
  };
}

export function assertProductCanBePublished(product) {
  const errors = [];

  if (!safeStorageKeySchema.safeParse(product.modelUrl).success) {
    errors.push("modelUrl must be a valid relative asset key");
  }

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
