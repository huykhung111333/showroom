const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function validateProductsResponse(products) {
  if (!Array.isArray(products)) {
    throw createMalformedApiError("Products API must return an array");
  }

  return products.map((product, index) => {
    assertObject(product, `products[${index}]`);

    return {
      id: requireNonEmptyString(product.id, `products[${index}].id`),
      name: requireNonEmptyString(product.name, `products[${index}].name`),
      description: normalizeOptionalString(
        product.description,
        `products[${index}].description`,
      ),
      modelKey: normalizeOptionalString(
        product.modelKey,
        `products[${index}].modelKey`,
      ),
      thumbnailUrl: normalizeOptionalString(
        product.thumbnailUrl,
        `products[${index}].thumbnailUrl`,
      ),
      modelUrl: normalizeOptionalString(
        product.modelUrl,
        `products[${index}].modelUrl`,
      ),
      modelAsset: normalizeModelAsset(
        product.modelAsset,
        `products[${index}].modelAsset`,
      ),
      status: normalizeProductStatus(product.status, `products[${index}].status`),
      publishedAt: normalizeOptionalString(
        product.publishedAt,
        `products[${index}].publishedAt`,
      ),
    };
  });
}

function normalizeModelAsset(value, path) {
  if (value == null) return null;
  assertObject(value, path);
  if (!["PENDING", "READY", "INVALID", "MISSING"].includes(value.status)) {
    throw createMalformedApiError(`${path}.status must be a valid asset status`);
  }
  return {
    id: requireNonEmptyString(value.id, `${path}.id`),
    key: requireNonEmptyString(value.key, `${path}.key`),
    kind: requireNonEmptyString(value.kind, `${path}.kind`),
    status: value.status,
    validationErrors: value.validationErrors ?? null,
    lastValidatedAt: normalizeOptionalString(value.lastValidatedAt, `${path}.lastValidatedAt`),
  };
}

function normalizeProductStatus(value, path) {
  if (value == null) {
    return null;
  }

  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(value)) {
    throw createMalformedApiError(`${path} must be a valid product status`);
  }

  return value;
}

export function validateProductConfigResponse(product) {
  assertObject(product, "product config");

  const colors = requireArray(product.colors, "product config.colors").map(
    (color, index) => validateColor(color, index),
  );
  const materials = requireArray(
    product.materials,
    "product config.materials",
  ).map((material, index) => validateMaterial(material, index));
  const hotspots = requireArray(
    product.hotspots,
    "product config.hotspots",
  ).map((hotspot, index) => validateHotspot(hotspot, index));
  const tourSteps = requireArray(
    product.tourSteps,
    "product config.tourSteps",
  )
    .map((tourStep, index) => validateTourStep(tourStep, index))
    .sort((left, right) => left.order - right.order);

  if (colors.length === 0) {
    throw createMalformedApiError("product config.colors must not be empty");
  }

  if (materials.length === 0) {
    throw createMalformedApiError("product config.materials must not be empty");
  }

  if (hotspots.length === 0) {
    throw createMalformedApiError("product config.hotspots must not be empty");
  }

  if (tourSteps.length === 0) {
    throw createMalformedApiError("product config.tourSteps must not be empty");
  }

  const hotspotIds = new Set(hotspots.map((hotspot) => hotspot.id));

  for (const tourStep of tourSteps) {
    if (tourStep.hotspotId && !hotspotIds.has(tourStep.hotspotId)) {
      throw createMalformedApiError(
        `tour step "${tourStep.id}" references missing hotspot "${tourStep.hotspotId}"`,
      );
    }
  }

  return {
    id: requireNonEmptyString(product.id, "product config.id"),
    name: requireNonEmptyString(product.name, "product config.name"),
    description: normalizeOptionalString(
      product.description,
      "product config.description",
    ),
    modelUrl: requireNonEmptyString(product.modelUrl, "product config.modelUrl"),
    defaultColorId: resolveDefaultVariantId(
      product.defaultColorId,
      colors,
      "product config.defaultColorId",
    ),
    defaultMaterialId: resolveDefaultVariantId(
      product.defaultMaterialId,
      materials,
      "product config.defaultMaterialId",
    ),
    colors,
    materials,
    hotspots,
    tourSteps,
  };
}

export function validateEnvironmentsResponse(environments) {
  if (!Array.isArray(environments) || environments.length === 0) {
    throw createMalformedApiError("Environment API returned no environments");
  }

  return environments.map((environment, index) => {
    assertObject(environment, `environments[${index}]`);

    return {
      id: requireNonEmptyString(environment.id, `environments[${index}].id`),
      name: requireNonEmptyString(
        environment.name,
        `environments[${index}].name`,
      ),
      hdrUrl: normalizeOptionalString(
        environment.hdrUrl,
        `environments[${index}].hdrUrl`,
      ),
      ambientIntensity: requireFiniteNumber(
        environment.ambientIntensity,
        `environments[${index}].ambientIntensity`,
      ),
      directionalIntensity: requireFiniteNumber(
        environment.directionalIntensity,
        `environments[${index}].directionalIntensity`,
      ),
      directionalPosition: requireVector3(
        environment.directionalPosition,
        `environments[${index}].directionalPosition`,
      ),
      environmentIntensity: normalizeOptionalNonNegativeNumber(
        environment.environmentIntensity,
        `environments[${index}].environmentIntensity`,
        1,
      ),
      backgroundMode: normalizeOptionalBackgroundMode(
        environment.backgroundMode,
        `environments[${index}].backgroundMode`,
      ),
      backgroundColor: normalizeOptionalHex(
        environment.backgroundColor,
        `environments[${index}].backgroundColor`,
      ) ?? "#f2f0eb",
      backgroundBlurriness: normalizeOptionalUnitInterval(
        environment.backgroundBlurriness,
        `environments[${index}].backgroundBlurriness`,
      ) ?? 0.35,
      isDefault: Boolean(environment.isDefault),
    };
  });
}

function validateColor(color, index) {
  assertObject(color, `product config.colors[${index}]`);

  return {
    id: requireNonEmptyString(color.id, `product config.colors[${index}].id`),
    name: requireNonEmptyString(
      color.label,
      `product config.colors[${index}].label`,
    ),
    color: normalizeOptionalHex(
      color.value,
      `product config.colors[${index}].value`,
    ),
    preserveOriginal: Boolean(color.preserveOriginal),
  };
}

function validateMaterial(material, index) {
  assertObject(material, `product config.materials[${index}]`);

  return {
    id: requireNonEmptyString(
      material.id,
      `product config.materials[${index}].id`,
    ),
    name: requireNonEmptyString(
      material.label,
      `product config.materials[${index}].label`,
    ),
    roughness: normalizeOptionalUnitInterval(
      material.roughness,
      `product config.materials[${index}].roughness`,
    ),
    metalness: normalizeOptionalUnitInterval(
      material.metalness,
      `product config.materials[${index}].metalness`,
    ),
    preserveOriginal: Boolean(material.preserveOriginal),
  };
}

function validateHotspot(hotspot, index) {
  assertObject(hotspot, `product config.hotspots[${index}]`);

  const position = requireVector3(
    hotspot.markerPosition,
    `product config.hotspots[${index}].markerPosition`,
  );

  return {
    id: requireNonEmptyString(
      hotspot.id,
      `product config.hotspots[${index}].id`,
    ),
    title: requireNonEmptyString(
      hotspot.title,
      `product config.hotspots[${index}].title`,
    ),
    description: normalizeRequiredString(
      hotspot.description,
      `product config.hotspots[${index}].description`,
    ),
    markerPosition: position,
    position,
    cameraPosition: requireVector3(
      hotspot.cameraPosition,
      `product config.hotspots[${index}].cameraPosition`,
    ),
    target: requireVector3(
      hotspot.target,
      `product config.hotspots[${index}].target`,
    ),
  };
}

function validateTourStep(tourStep, index) {
  assertObject(tourStep, `product config.tourSteps[${index}]`);

  return {
    id: requireNonEmptyString(
      tourStep.id,
      `product config.tourSteps[${index}].id`,
    ),
    order: requireNonNegativeInteger(
      tourStep.order,
      `product config.tourSteps[${index}].order`,
    ),
    hotspotId: normalizeOptionalString(
      tourStep.hotspotId,
      `product config.tourSteps[${index}].hotspotId`,
    ),
    title: requireNonEmptyString(
      tourStep.title,
      `product config.tourSteps[${index}].title`,
    ),
    description: normalizeRequiredString(
      tourStep.description,
      `product config.tourSteps[${index}].description`,
    ),
    cameraPosition: requireVector3(
      tourStep.cameraPosition,
      `product config.tourSteps[${index}].cameraPosition`,
    ),
    target: requireVector3(
      tourStep.target,
      `product config.tourSteps[${index}].target`,
    ),
    duration: requirePositiveNumber(
      tourStep.duration,
      `product config.tourSteps[${index}].duration`,
    ),
  };
}

function requireArray(value, path) {
  if (!Array.isArray(value)) {
    throw createMalformedApiError(`${path} must be an array`);
  }

  return value;
}

function assertObject(value, path) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw createMalformedApiError(`${path} must be an object`);
  }
}

function requireNonEmptyString(value, path) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw createMalformedApiError(`${path} must be a non-empty string`);
  }

  return value.trim();
}

function normalizeRequiredString(value, path) {
  if (typeof value !== "string") {
    throw createMalformedApiError(`${path} must be a string`);
  }

  return value;
}

function normalizeOptionalString(value, path) {
  if (value == null) {
    return null;
  }

  if (typeof value !== "string") {
    throw createMalformedApiError(`${path} must be a string when provided`);
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
}

function requireFiniteNumber(value, path) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw createMalformedApiError(`${path} must be a finite number`);
  }

  return value;
}

function requirePositiveNumber(value, path) {
  const number = requireFiniteNumber(value, path);

  if (number <= 0) {
    throw createMalformedApiError(`${path} must be greater than 0`);
  }

  return number;
}

function requireNonNegativeInteger(value, path) {
  if (!Number.isInteger(value) || value < 0) {
    throw createMalformedApiError(`${path} must be a non-negative integer`);
  }

  return value;
}

function requireVector3(value, path) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw createMalformedApiError(`${path} must be an array of 3 numbers`);
  }

  return value.map((entry, index) =>
    requireFiniteNumber(entry, `${path}[${index}]`),
  );
}

function normalizeOptionalHex(value, path) {
  if (value == null) {
    return null;
  }

  if (typeof value !== "string" || !HEX_COLOR_PATTERN.test(value.trim())) {
    throw createMalformedApiError(`${path} must be a valid hex color`);
  }

  return value.trim();
}

function normalizeOptionalUnitInterval(value, path) {
  if (value == null) {
    return null;
  }

  const number = requireFiniteNumber(value, path);

  if (number < 0 || number > 1) {
    throw createMalformedApiError(`${path} must be between 0 and 1`);
  }

  return number;
}

function normalizeOptionalNonNegativeNumber(value, path, fallback) {
  if (value == null) {
    return fallback;
  }

  const number = requireFiniteNumber(value, path);

  if (number < 0) {
    throw createMalformedApiError(`${path} must be non-negative`);
  }

  return number;
}

function normalizeOptionalBackgroundMode(value, path) {
  if (value == null) {
    return "color";
  }

  if (!["color", "hdr", "blurred-hdr"].includes(value)) {
    throw createMalformedApiError(
      `${path} must be one of color, hdr, or blurred-hdr`,
    );
  }

  return value;
}

function resolveDefaultVariantId(defaultId, variants, path) {
  if (defaultId == null) {
    return variants[0]?.id ?? null;
  }

  const normalizedDefaultId = requireNonEmptyString(defaultId, path);

  if (!variants.some((variant) => variant.id === normalizedDefaultId)) {
    throw createMalformedApiError(
      `${path} must reference an existing variant in the same API response`,
    );
  }

  return normalizedDefaultId;
}

function createMalformedApiError(message) {
  const error = new Error(message);
  error.name = "MalformedApiResponseError";
  return error;
}
