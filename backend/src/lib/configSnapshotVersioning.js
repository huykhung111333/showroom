// X1 (DATA-002): explicit schemaVersion + normalizers for Product and
// Showroom configSnapshot JSON blobs (ProductDraft/ProductPublishedConfig,
// ShowroomDraft/ShowroomPublishedConfig). Previously these snapshots carried
// no version tag at all (docs/DECISIONS.md: "A full schemaVersion/normalizer
// migration remains roadmap work") — every consumer just trusted whatever
// shape happened to be stored.
//
// Each `*_UPGRADES` map is keyed by the version an entry upgrades *from*, so
// `normalize()` can walk an arbitrary legacy snapshot forward one version at
// a time up to CURRENT. A snapshot with no `schemaVersion` field is treated
// as version 0 ("legacy", i.e. everything written before this change).
// There is no real shape change yet — the v0 upgrade step is a no-op — but
// the mechanism now exists for the *next* real snapshot shape change to
// register a step here instead of inventing another ad-hoc dual-read-only
// migration (the pattern Guided Tour → Hotspot Navigation had to use).

export const PRODUCT_CONFIG_SCHEMA_VERSION = 1;
export const SHOWROOM_CONFIG_SCHEMA_VERSION = 3;
export const SHOWROOM_CONFIG_MIN_WRITE_SCHEMA_VERSION = 2;

const DEFAULT_SHOWROOM_POST_PROCESSING = Object.freeze({
  enabled: false,
  ambientOcclusion: Object.freeze({
    enabled: false,
    intensity: 1,
  }),
  bloom: Object.freeze({
    enabled: false,
    strength: 0.3,
    radius: 0.2,
    threshold: 1,
  }),
});

const PRODUCT_UPGRADES = {
  0: (snapshot) => snapshot,
};

const SHOWROOM_UPGRADES = {
  0: (snapshot) => snapshot,
  1: (snapshot) => ({
    ...snapshot,
    lightingConfig: {
      ...(snapshot?.lightingConfig && typeof snapshot.lightingConfig === "object"
        ? snapshot.lightingConfig
        : {}),
      renderProfile: snapshot?.lightingConfig?.renderProfile ?? "legacy-v1",
    },
  }),
  2: (snapshot) => {
    const lightingConfig = snapshot?.lightingConfig && typeof snapshot.lightingConfig === "object"
      ? snapshot.lightingConfig
      : {};
    const postProcessing = lightingConfig.postProcessing && typeof lightingConfig.postProcessing === "object"
      ? lightingConfig.postProcessing
      : {};
    const ambientOcclusion = postProcessing.ambientOcclusion && typeof postProcessing.ambientOcclusion === "object"
      ? postProcessing.ambientOcclusion
      : {};
    const bloom = postProcessing.bloom && typeof postProcessing.bloom === "object"
      ? postProcessing.bloom
      : {};
    return {
      ...snapshot,
      lightingConfig: {
        ...lightingConfig,
        transparentShadowMode: lightingConfig.transparentShadowMode ?? "legacy",
        dirTarget: lightingConfig.dirTarget ?? [0, 0, 0],
        dirShadowIntensity: lightingConfig.dirShadowIntensity ?? 1,
        dirShadowBlurSamples: lightingConfig.dirShadowBlurSamples ?? 8,
        localLights: Array.isArray(lightingConfig.localLights) ? lightingConfig.localLights : [],
        postProcessing: {
          ...postProcessing,
          enabled: postProcessing.enabled ?? DEFAULT_SHOWROOM_POST_PROCESSING.enabled,
          ambientOcclusion: {
            ...ambientOcclusion,
            enabled: ambientOcclusion.enabled ?? DEFAULT_SHOWROOM_POST_PROCESSING.ambientOcclusion.enabled,
            intensity: ambientOcclusion.intensity ?? DEFAULT_SHOWROOM_POST_PROCESSING.ambientOcclusion.intensity,
          },
          bloom: {
            ...bloom,
            enabled: bloom.enabled ?? DEFAULT_SHOWROOM_POST_PROCESSING.bloom.enabled,
            strength: bloom.strength ?? DEFAULT_SHOWROOM_POST_PROCESSING.bloom.strength,
            radius: bloom.radius ?? DEFAULT_SHOWROOM_POST_PROCESSING.bloom.radius,
            threshold: bloom.threshold ?? DEFAULT_SHOWROOM_POST_PROCESSING.bloom.threshold,
          },
        },
      },
    };
  },
};

function normalize(snapshot, upgrades, currentVersion) {
  const input = snapshot && typeof snapshot === "object" ? snapshot : {};
  const { schemaVersion, ...rest } = input;
  let version = Number.isInteger(schemaVersion) ? schemaVersion : 0;
  let value = rest;
  // A version ahead of CURRENT (e.g. data written by a later app version, in
  // a rollback scenario) is left untouched rather than downgraded.
  while (version < currentVersion) {
    const upgrade = upgrades[version];
    if (!upgrade) break; // no registered path past this point — stop rather than guess
    value = upgrade(value);
    version += 1;
  }
  return { ...value, schemaVersion: version };
}

function projectShowroomSnapshotToV2(snapshot) {
  const lightingConfig = snapshot?.lightingConfig && typeof snapshot.lightingConfig === "object"
    ? snapshot.lightingConfig
    : {};
  const {
    transparentShadowMode: _transparentShadowMode,
    dirTarget: _dirTarget,
    dirShadowIntensity: _dirShadowIntensity,
    dirShadowBlurSamples: _dirShadowBlurSamples,
    localLights: _localLights,
    postProcessing: _postProcessing,
    ...v2LightingConfig
  } = lightingConfig;
  return {
    ...snapshot,
    lightingConfig: v2LightingConfig,
    schemaVersion: 2,
  };
}

export function resolveShowroomConfigWriteSchemaVersion(env = process.env) {
  const configured = env.SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION;
  if (configured === undefined || configured === "") return SHOWROOM_CONFIG_SCHEMA_VERSION;
  const version = Number(configured);
  if (
    !Number.isInteger(version)
    || version < SHOWROOM_CONFIG_MIN_WRITE_SCHEMA_VERSION
    || version > SHOWROOM_CONFIG_SCHEMA_VERSION
  ) {
    throw new Error(
      `SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION must be an integer from ${SHOWROOM_CONFIG_MIN_WRITE_SCHEMA_VERSION} to ${SHOWROOM_CONFIG_SCHEMA_VERSION}`,
    );
  }
  return version;
}

export function normalizeProductConfigSnapshot(snapshot) {
  return normalize(snapshot, PRODUCT_UPGRADES, PRODUCT_CONFIG_SCHEMA_VERSION);
}

export function normalizeShowroomConfigSnapshot(snapshot) {
  return normalize(snapshot, SHOWROOM_UPGRADES, SHOWROOM_CONFIG_SCHEMA_VERSION);
}

export function prepareShowroomConfigSnapshotForWrite(
  snapshot,
  {
    storedSchemaVersion = snapshot?.schemaVersion,
    writeSchemaVersion = resolveShowroomConfigWriteSchemaVersion(),
  } = {},
) {
  const normalized = normalizeShowroomConfigSnapshot(snapshot);
  if (writeSchemaVersion === SHOWROOM_CONFIG_SCHEMA_VERSION) return normalized;
  // A rollback pin stops introducing v3 rows; it must never down-migrate a
  // snapshot that was already persisted as v3 and then edited.
  if (
    writeSchemaVersion === 2
    && Number.isInteger(storedSchemaVersion)
    && storedSchemaVersion >= SHOWROOM_CONFIG_SCHEMA_VERSION
  ) {
    return normalized;
  }
  if (writeSchemaVersion === 2) return projectShowroomSnapshotToV2(normalized);
  throw new Error(`Unsupported Showroom config write schema version: ${writeSchemaVersion}`);
}
