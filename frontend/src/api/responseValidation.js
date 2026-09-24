import { normalizeProductBackgroundConfig } from "../../../shared/productBackgroundConfig.js";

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
      // Already present on the backend's serializeProduct() response
      // (used by both the listing and single-product endpoints), just not
      // previously threaded through here - Product Detail needs it and
      // this is the lightweight endpoint it fetches from.
      gallery: optionalArray(product.gallery, `products[${index}].gallery`),
      status: normalizeProductStatus(product.status, `products[${index}].status`),
      publishedAt: normalizeOptionalString(
        product.publishedAt,
        `products[${index}].publishedAt`,
      ),
      createdAt: normalizeOptionalString(
        product.createdAt,
        `products[${index}].createdAt`,
      ),
      updatedAt: normalizeOptionalString(
        product.updatedAt,
        `products[${index}].updatedAt`,
      ),
      catalogMetadata: normalizeCatalogMetadata(
        product.catalogMetadata,
        `products[${index}].catalogMetadata`,
      ),
      // List capabilities are advisory UI state only; the API remains the
      // authorization authority. Defaulting omitted fields preserves old
      // compatible list mocks/endpoints during a rolling deployment.
      canWrite: normalizeOptionalBoolean(product.canWrite, `products[${index}].canWrite`, true),
      canPublish: normalizeOptionalBoolean(product.canPublish, `products[${index}].canPublish`, true),
      draftRevision: normalizeOptionalPositiveInteger(
        product.draftRevision,
        `products[${index}].draftRevision`,
      ),
    };
  });
}

export function validateProductCatalogResponse(value) {
  assertObject(value, "product catalog");
  return {
    data: validateProductsResponse(value.data),
    total: requireNonNegativeInteger(value.total, "product catalog.total"),
    limit: requireNonNegativeInteger(value.limit, "product catalog.limit"),
    offset: requireNonNegativeInteger(value.offset, "product catalog.offset"),
    nextCursor: normalizeOptionalString(value.nextCursor, "product catalog.nextCursor"),
  };
}

export function validateShowroomCatalogResponse(value) {
  assertObject(value, "showroom catalog");
  if (!Array.isArray(value.data)) {
    throw createMalformedApiError("showroom catalog.data must be an array");
  }
  return {
    data: value.data.map((showroom, index) => {
      const path = `showroom catalog.data[${index}]`;
      assertObject(showroom, path);
      const spaceType = requireNonEmptyString(showroom.spaceType, `${path}.spaceType`);
      if (!["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"].includes(spaceType)) {
        throw createMalformedApiError(`${path}.spaceType must be a valid showroom space type`);
      }
      return {
        id: requireNonEmptyString(showroom.id, `${path}.id`),
        name: requireNonEmptyString(showroom.name, `${path}.name`),
        slug: normalizeOptionalString(showroom.slug, `${path}.slug`),
        description: normalizeOptionalString(showroom.description, `${path}.description`),
        spaceType,
        thumbnailAssetId: normalizeOptionalString(showroom.thumbnailAssetId, `${path}.thumbnailAssetId`),
        thumbnailUrl: normalizeOptionalString(showroom.thumbnailUrl, `${path}.thumbnailUrl`),
        ...(showroom.visual !== undefined
          ? { visual: normalizeShowroomCardVisual(showroom.visual, `${path}.visual`) }
          : {}),
        gallery: normalizeShowroomCardGallery(showroom.gallery, `${path}.gallery`),
        placementCount: requireNonNegativeInteger(showroom.placementCount, `${path}.placementCount`),
        publishedAt: normalizeOptionalString(showroom.publishedAt, `${path}.publishedAt`),
      };
    }),
    total: requireNonNegativeInteger(value.total, "showroom catalog.total"),
    limit: requireNonNegativeInteger(value.limit, "showroom catalog.limit"),
    offset: requireNonNegativeInteger(value.offset, "showroom catalog.offset"),
    // Only cursor-capable sorts (see backend publicCatalogQuery.js) send this;
    // omitted entirely for offset-only requests, so it's only normalized
    // (and re-attached) when the server actually sent the key.
    ...(value.nextCursor !== undefined
      ? { nextCursor: normalizeOptionalString(value.nextCursor, "showroom catalog.nextCursor") }
      : {}),
  };
}

export function validateReleaseNotesResponse(value) {
  assertObject(value, "release notes catalog");
  if (!Array.isArray(value.data)) {
    throw createMalformedApiError("release notes catalog.data must be an array");
  }

  return {
    data: value.data.map((note, index) => {
      const path = `release notes catalog.data[${index}]`;
      assertObject(note, path);
      assertObject(note.body, `${path}.body`);
      if (note.body.type !== "doc" || !Array.isArray(note.body.content)) {
        throw createMalformedApiError(`${path}.body must be a release note document`);
      }
      return {
        id: requireNonEmptyString(note.id, `${path}.id`),
        title: requireNonEmptyString(note.title, `${path}.title`),
        body: note.body,
        publishedAt: requireNonEmptyString(note.publishedAt, `${path}.publishedAt`),
        createdAt: normalizeOptionalString(note.createdAt, `${path}.createdAt`),
        images: optionalArray(note.images, `${path}.images`).map((image, imageIndex) => {
          assertObject(image, `${path}.images[${imageIndex}]`);
          return {
            id: requireNonEmptyString(image.id, `${path}.images[${imageIndex}].id`),
            url: requireNonEmptyString(image.url, `${path}.images[${imageIndex}].url`),
          };
        }),
      };
    }),
    total: requireNonNegativeInteger(value.total, "release notes catalog.total"),
    limit: requireNonNegativeInteger(value.limit, "release notes catalog.limit"),
    offset: requireNonNegativeInteger(value.offset, "release notes catalog.offset"),
  };
}

function normalizeCatalogMetadata(value, path) {
  if (value == null) return null;
  assertObject(value, path);
  return {
    category: normalizeOptionalString(value.category, `${path}.category`),
    material: normalizeOptionalString(value.material, `${path}.material`),
    variantCount: normalizeOptionalNonNegativeInteger(value.variantCount, `${path}.variantCount`),
    views: normalizeOptionalNonNegativeInteger(value.views, `${path}.views`),
    saves: normalizeOptionalNonNegativeInteger(value.saves, `${path}.saves`),
    popularity: normalizeOptionalNonNegativeInteger(value.popularity, `${path}.popularity`),
    updatedAt: normalizeOptionalString(value.updatedAt, `${path}.updatedAt`),
  };
}

function normalizeShowroomCardVisual(value, path) {
  if (value == null) return null;
  assertObject(value, path);
  return {
    url: normalizeOptionalString(value.url, `${path}.url`),
    origin: normalizeOptionalString(value.origin, `${path}.origin`),
    isAutoGenerated: normalizeOptionalBoolean(value.isAutoGenerated, `${path}.isAutoGenerated`, false),
  };
}

function normalizeShowroomCardGallery(value, path) {
  const gallery = optionalArray(value, path);
  if (gallery.length > 2) {
    throw createMalformedApiError(`${path} must contain at most 2 images`);
  }
  return gallery.map((item, index) => {
    const itemPath = `${path}[${index}]`;
    assertObject(item, itemPath);
    return {
      id: requireNonEmptyString(item.id, `${itemPath}.id`),
      url: requireNonEmptyString(item.url, `${itemPath}.url`),
      altText: normalizeOptionalString(item.altText, `${itemPath}.altText`),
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

  const snapshot =
    product.publishedConfig?.configSnapshot &&
    typeof product.publishedConfig.configSnapshot === "object"
      ? product.publishedConfig.configSnapshot
      : {};
  const source = { ...snapshot };

  const colors = optionalArray(
    source.colors ?? product.colors,
    "product config.colors",
  ).map(
    (color, index) => validateColor(color, index),
  );
  const materials = optionalArray(
    source.materials ?? product.materials,
    "product config.materials",
  ).map((material, index) => validateMaterial(material, index));
  const hotspots = optionalArray(
    source.hotspots ?? product.hotspots,
    "product config.hotspots",
  ).map((hotspot, index) => validateHotspot(hotspot, index));
  const legacyTourSteps = optionalArray(
    source.tourSteps ?? product.tourSteps,
    "product config.tourSteps",
  )
    .map((tourStep, index) => validateTourStep(tourStep, index))
    .sort((left, right) => left.order - right.order);
  const tour = validateTour(source.tour, legacyTourSteps);

  const hotspotIds = new Set(hotspots.map((hotspot) => hotspot.id));

  for (const tourStep of tour.steps) {
    if (tourStep.hotspotId && !hotspotIds.has(tourStep.hotspotId)) {
      throw createMalformedApiError(
        `tour step "${tourStep.id}" references missing hotspot "${tourStep.hotspotId}"`,
      );
    }
  }

  return {
    id: requireNonEmptyString(product.id, "product config.id"),
    name: requireNonEmptyString(product.name ?? source.name, "product config.name"),
    description: normalizeOptionalString(
      product.description ?? source.description,
      "product config.description",
    ),
    modelUrl: requireNonEmptyString(
      product.modelUrl ?? source.modelUrl,
      "product config.modelUrl",
    ),
    thumbnailUrl: normalizeOptionalString(
      product.thumbnailUrl ?? source.thumbnailUrl,
      "product config.thumbnailUrl",
    ),
    modelAsset: normalizeModelAsset(
      product.modelAsset ?? source.modelAsset,
      "product config.modelAsset",
    ),
    publishedAt: normalizeOptionalString(
      product.publishedConfig?.publishedAt ?? product.publishedAt ?? source.publishedAt,
      "product config.publishedAt",
    ),
    environmentConfig: normalizeOptionalObject(
      mergeResolvedProductConfig(source.environmentConfig, product.environmentConfig, "product config.environmentConfig"),
      "product config.environmentConfig",
    ),
    backgroundConfig: normalizeProductBackgroundConfig(source.backgroundConfig ?? product.backgroundConfig),
    floorConfig: normalizeOptionalObject(
      source.floorConfig ?? product.floorConfig,
      "product config.floorConfig",
    ),
    lightingConfig: normalizeOptionalObject(
      source.lightingConfig ?? product.lightingConfig,
      "product config.lightingConfig",
    ),
    experienceConfig: normalizeOptionalObject(
      mergeResolvedProductConfig(source.experienceConfig, product.experienceConfig, "product config.experienceConfig"),
      "product config.experienceConfig",
    ),
    cameraConfig: normalizeOptionalObject(
      source.cameraConfig ?? product.cameraConfig,
      "product config.cameraConfig",
    ),
    introConfig: normalizeOptionalObject(
      source.introConfig ?? product.introConfig,
      "product config.introConfig",
    ),
    viewMode: normalizeOptionalString(source.viewMode ?? product.viewMode, "product config.viewMode") ?? "orbit",
    gallery: optionalArray(product.gallery ?? source.gallery, "product config.gallery"),
    productInfo: normalizeOptionalObject(
      source.productInfo ?? product.productInfo,
      "product config.productInfo",
    ),
    hotspotNavigation: normalizeOptionalObject(
      source.hotspotNavigation ?? product.hotspotNavigation,
      "product config.hotspotNavigation",
    ),
    defaultColorId: resolveDefaultVariantId(
      source.defaultColorId ?? product.defaultColorId,
      colors,
      "product config.defaultColorId",
    ),
    defaultMaterialId: resolveDefaultVariantId(
      source.defaultMaterialId ?? product.defaultMaterialId,
      materials,
      "product config.defaultMaterialId",
    ),
    colors,
    materials,
    hotspots,
    tour,
    tourSteps: legacyTourSteps.length > 0 ? legacyTourSteps : tour.steps,
  };
}

export function validateEnvironmentsResponse(environments) {
  if (!Array.isArray(environments)) {
    throw createMalformedApiError("Environments API must return an array");
  }

  return environments.map((environment, index) => {
    assertObject(environment, `environments[${index}]`);

    const backgroundMode = normalizeOptionalString(
      environment.backgroundMode,
      `environments[${index}].backgroundMode`,
    ) ?? "color";
    if (!["color", "hdr", "blurred-hdr"].includes(backgroundMode)) {
      throw createMalformedApiError(`environments[${index}].backgroundMode must be a valid background mode`);
    }
    const status = normalizeOptionalString(environment.status, `environments[${index}].status`) ?? "PUBLIC";
    if (!["DRAFT", "PUBLIC", "ARCHIVED"].includes(status)) {
      throw createMalformedApiError(`environments[${index}].status must be a valid environment status`);
    }

    return {
      id: requireNonEmptyString(environment.id, `environments[${index}].id`),
      name: requireNonEmptyString(environment.name, `environments[${index}].name`),
      status,
      hdrUrl: requireNonEmptyString(environment.hdrUrl, `environments[${index}].hdrUrl`),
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
      environmentIntensity: optionalPositiveNumber(
        environment.environmentIntensity,
        `environments[${index}].environmentIntensity`,
      ) ?? 1,
      backgroundMode,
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

  const label = requireNonEmptyString(
    color.label,
    `product config.colors[${index}].label`,
  );
  const value = normalizeOptionalHex(
    color.value,
    `product config.colors[${index}].value`,
  );

  return {
    id: requireNonEmptyString(color.id, `product config.colors[${index}].id`),
    name: label,
    label,
    color: value,
    value,
    preserveOriginal: Boolean(color.preserveOriginal),
    targetMaterialNames: normalizeTargetMaterialNames(
      color.targetMaterialNames,
      `product config.colors[${index}].targetMaterialNames`,
    ),
  };
}

function validateMaterial(material, index) {
  assertObject(material, `product config.materials[${index}]`);

  const label = requireNonEmptyString(
    material.label,
    `product config.materials[${index}].label`,
  );

  return {
    id: requireNonEmptyString(
      material.id,
      `product config.materials[${index}].id`,
    ),
    name: label,
    label,
    roughness: normalizeOptionalUnitInterval(
      material.roughness,
      `product config.materials[${index}].roughness`,
    ),
    metalness: normalizeOptionalUnitInterval(
      material.metalness,
      `product config.materials[${index}].metalness`,
    ),
    preserveOriginal: Boolean(material.preserveOriginal),
    targetMaterialNames: normalizeTargetMaterialNames(
      material.targetMaterialNames,
      `product config.materials[${index}].targetMaterialNames`,
    ),
  };
}

function validateHotspot(hotspot, index) {
  assertObject(hotspot, `product config.hotspots[${index}]`);

  const position = optionalVector3(
    hotspot.marker?.position ?? hotspot.markerPosition ?? hotspot.position,
    `product config.hotspots[${index}].markerPosition`,
  ) ?? [0, 0, 0];

  return {
    id: requireNonEmptyString(
      hotspot.id ?? hotspot.localId,
      `product config.hotspots[${index}].id`,
    ),
    localId: normalizeOptionalString(
      hotspot.localId,
      `product config.hotspots[${index}].localId`,
    ),
    title: normalizeRequiredString(
      hotspot.title,
      `product config.hotspots[${index}].title`,
    ),
    description: normalizeRequiredString(
      hotspot.description,
      `product config.hotspots[${index}].description`,
    ),
    marker: normalizeOptionalObject(
      hotspot.marker,
      `product config.hotspots[${index}].marker`,
    ),
    focus: normalizeOptionalObject(
      hotspot.focus,
      `product config.hotspots[${index}].focus`,
    ),
    action: normalizeOptionalObject(
      hotspot.action,
      `product config.hotspots[${index}].action`,
    ),
    markerPosition: position,
    position,
    cameraPosition: optionalVector3(
      hotspot.cameraPosition,
      `product config.hotspots[${index}].cameraPosition`,
    ) ?? hotspot.focus?.cameraPosition ?? null,
    target: optionalVector3(
      hotspot.target ?? hotspot.cameraTarget,
      `product config.hotspots[${index}].target`,
    ) ?? hotspot.focus?.target ?? hotspot.focus?.cameraTarget ?? null,
    layerId: normalizeOptionalString(
      hotspot.layerId,
      `product config.hotspots[${index}].layerId`,
    ),
    visibilityRule: normalizeHotspotVisibilityRule(hotspot.visibilityRule),
  };
}

// visibilityRule is either the legacy string form ("always") or the schema-v2
// object form ({ mode, ... }) — never throw on either shape; an unrecognized
// value just falls back to null (== "always" downstream), never blocks the
// whole viewer from rendering.
function normalizeHotspotVisibilityRule(value) {
  if (value == null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  return null;
}

function validateTourStep(tourStep, index, path = "product config.tourSteps") {
  assertObject(tourStep, `${path}[${index}]`);

  return {
    id: requireNonEmptyString(
      tourStep.id ?? tourStep.localId,
      `${path}[${index}].id`,
    ),
    localId: normalizeOptionalString(
      tourStep.localId,
      `${path}[${index}].localId`,
    ),
    order: optionalNonNegativeInteger(
      tourStep.order,
      `${path}[${index}].order`,
    ) ?? index,
    hotspotId: normalizeOptionalString(
      tourStep.hotspotId,
      `${path}[${index}].hotspotId`,
    ),
    title: normalizeRequiredString(
      tourStep.title,
      `${path}[${index}].title`,
    ),
    description: normalizeRequiredString(
      tourStep.description,
      `${path}[${index}].description`,
    ),
    cameraPosition: optionalVector3(
      tourStep.cameraPosition,
      `${path}[${index}].cameraPosition`,
    ),
    cameraTarget: optionalVector3(
      tourStep.cameraTarget ?? tourStep.target,
      `${path}[${index}].cameraTarget`,
    ),
    target: optionalVector3(
      tourStep.target ?? tourStep.cameraTarget,
      `${path}[${index}].target`,
    ),
    duration: optionalPositiveNumber(
      tourStep.duration,
      `${path}[${index}].duration`,
    ) ?? 2,
  };
}

function requireArray(value, path) {
  if (!Array.isArray(value)) {
    throw createMalformedApiError(`${path} must be an array`);
  }

  return value;
}

function optionalArray(value, path) {
  if (value == null) return [];
  return requireArray(value, path);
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
  if (value == null) return "";
  if (typeof value !== "string") {
    throw createMalformedApiError(`${path} must be a string`);
  }

  return value;
}

function normalizeOptionalObject(value, path) {
  if (value == null) return null;
  assertObject(value, path);
  return value;
}

// Published snapshots preserve authored identity/configuration only. The API
// resolves transient public asset URLs alongside them; retain those URLs for
// the runtime instead of allowing the snapshot's partial object to mask them.
function mergeResolvedProductConfig(snapshotValue, resolvedValue, path) {
  if (snapshotValue == null) return resolvedValue;
  if (resolvedValue == null) return snapshotValue;
  assertObject(snapshotValue, path);
  assertObject(resolvedValue, path);
  return { ...snapshotValue, ...resolvedValue };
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

function normalizeOptionalBoolean(value, path, fallback) {
  if (value == null) return fallback;
  if (typeof value !== "boolean") {
    throw createMalformedApiError(`${path} must be a boolean when provided`);
  }
  return value;
}

function normalizeOptionalPositiveInteger(value, path) {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < 0) {
    throw createMalformedApiError(`${path} must be a non-negative integer when provided`);
  }
  return value;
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

function optionalPositiveNumber(value, path) {
  if (value == null) return null;
  return requirePositiveNumber(value, path);
}

function requireNonNegativeInteger(value, path) {
  if (!Number.isInteger(value) || value < 0) {
    throw createMalformedApiError(`${path} must be a non-negative integer`);
  }

  return value;
}

function normalizeOptionalNonNegativeInteger(value, path) {
  if (value == null) return null;
  return requireNonNegativeInteger(value, path);
}

function optionalNonNegativeInteger(value, path) {
  if (value == null) return null;
  return requireNonNegativeInteger(value, path);
}

function requireVector3(value, path) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw createMalformedApiError(`${path} must be an array of 3 numbers`);
  }

  return value.map((entry, index) =>
    requireFiniteNumber(entry, `${path}[${index}]`),
  );
}

function optionalVector3(value, path) {
  if (value == null) return null;
  return requireVector3(value, path);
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

function normalizeTargetMaterialNames(value, path) {
  if (value == null) return [];
  if (!Array.isArray(value)) {
    throw createMalformedApiError(`${path} must be an array when provided`);
  }

  return [...new Set(value.map((entry, index) => requireNonEmptyString(entry, `${path}[${index}]`)))];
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

function validateTour(tour, fallbackSteps) {
  if (tour == null) {
    return {
      enabled: fallbackSteps.length > 0,
      autoPlay: false,
      loopMode: "none",
      steps: fallbackSteps,
    };
  }

  assertObject(tour, "product config.tour");
  const steps = optionalArray(tour.steps, "product config.tour.steps")
    .map((tourStep, index) => validateTourStep(tourStep, index, "product config.tour.steps"))
    .sort((left, right) => left.order - right.order);

  return {
    ...tour,
    enabled: Boolean(tour.enabled),
    autoPlay: Boolean(tour.autoPlay),
    loopMode: normalizeOptionalString(tour.loopMode, "product config.tour.loopMode") ?? "none",
    steps,
  };
}

function createMalformedApiError(message) {
  const error = new Error(message);
  error.name = "MalformedApiResponseError";
  return error;
}
