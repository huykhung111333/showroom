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

import { normalizeProductLightingConfig } from "./productLightingConfig.js";
import { normalizeProductBackgroundConfig } from "../../../shared/productBackgroundConfig.js";

export const PRODUCT_CONFIG_SCHEMA_VERSION = 9;
export const SHOWROOM_CONFIG_SCHEMA_VERSION = 5;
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
  // v2 makes Product lighting explicit. A missing legacy lightingConfig keeps
  // the established studio presentation while removing accidental runtime
  // fields such as public HDR URLs from snapshots.
  1: (snapshot) => ({
    ...snapshot,
    lightingConfig: normalizeProductLightingConfig(snapshot?.lightingConfig),
  }),
  // v3 narrows Daylight to directions that reach the fixed rear-window
  // opening. Existing v2 drafts and published configs converge safely on read.
  2: (snapshot) => ({
    ...snapshot,
    lightingConfig: normalizeProductLightingConfig(snapshot?.lightingConfig),
  }),
  // v4 recorded a procedural Daylight room skin. Keep this reader step so
  // interrupted v3 rollouts remain legible before v5 retires the feature.
  3: (snapshot) => (
    snapshot
  ),
  // v5 replaces the fixed procedural room with the asset-backed Experience
  // mode. Legacy skins intentionally collapse back to ordinary Orbit; room
  // URLs are response-only and must never become persisted configuration.
  4: (snapshot) => normalizeProductExperienceSnapshot(snapshot),
  // v6 adds persisted authoring preferences for collision-aware Experience
  // camera rotation. Legacy rooms stay usable with the safe automatic mode.
  5: (snapshot) => normalizeProductExperienceSnapshot(snapshot),
  // v7 adds an explicit product-to-room grounding preference. Existing
  // authored transforms remain manual so opening a legacy product cannot
  // unexpectedly move it; new room selections opt into auto grounding.
  6: (snapshot) => normalizeProductExperienceSnapshot(snapshot),
  // v8 gives Product its own visible background contract. It is intentionally
  // independent from the Environment catalog: HDR remains a lighting source.
  7: (snapshot) => ({
    ...snapshot,
    backgroundConfig: normalizeProductBackgroundConfig(snapshot?.backgroundConfig),
  }),
  // v9 changes solid background from a color-matched floor to no floor at
  // all. Re-normalizing drops the retired syncFloor marker on existing v8 rows.
  8: (snapshot) => ({
    ...snapshot,
    backgroundConfig: normalizeProductBackgroundConfig(snapshot?.backgroundConfig),
  }),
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
  3: (snapshot) => ({
    ...snapshot,
    exteriorConfig: snapshot?.exteriorConfig && typeof snapshot.exteriorConfig === "object"
      ? snapshot.exteriorConfig
      : {
        enabled: false,
        preset: "city",
        timeOfDay: "day",
        rotation: 0,
        horizon: 0,
        motion: "still",
        motionSpeed: 0.35,
      },
  }),
  // v5 adds an opt-in relationship between the directional key light and the
  // visible exterior sun. Existing snapshots deliberately remain unsynchronised
  // so publishing or opening them cannot alter their established appearance.
  4: (snapshot) => snapshot,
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
    sun: _sun,
    ...v2LightingConfig
  } = lightingConfig;
  const { exteriorConfig: _exteriorConfig, ...v2Snapshot } = snapshot;
  return {
    ...v2Snapshot,
    lightingConfig: v2LightingConfig,
    schemaVersion: 2,
  };
}

function projectShowroomSnapshotToV3(snapshot) {
  const lightingConfig = snapshot?.lightingConfig && typeof snapshot.lightingConfig === "object"
    ? snapshot.lightingConfig
    : {};
  const { sun: _sun, ...v3LightingConfig } = lightingConfig;
  const { exteriorConfig: _exteriorConfig, ...v3Snapshot } = snapshot;
  return { ...v3Snapshot, lightingConfig: v3LightingConfig, schemaVersion: 3 };
}

function projectShowroomSnapshotToV4(snapshot) {
  const lightingConfig = snapshot?.lightingConfig && typeof snapshot.lightingConfig === "object"
    ? snapshot.lightingConfig
    : {};
  const { sun: _sun, ...v4LightingConfig } = lightingConfig;
  return { ...snapshot, lightingConfig: v4LightingConfig, schemaVersion: 4 };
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
  const normalized = normalize(snapshot, PRODUCT_UPGRADES, PRODUCT_CONFIG_SCHEMA_VERSION);
  // Preserve a future writer's payload untouched during rollback, matching the
  // generic normalizer's no-downgrade guarantee.
  return normalized.schemaVersion > PRODUCT_CONFIG_SCHEMA_VERSION
    ? normalized
    : normalizeProductExperienceSnapshot(normalized);
}

function normalizeProductExperienceSnapshot(snapshot) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  const { roomSkinId: _roomSkinId, experienceConfig, ...withoutRoomSkin } = source;
  if (!experienceConfig || typeof experienceConfig !== "object" || Array.isArray(experienceConfig)) {
    return withoutRoomSkin;
  }
  const {
    roomAsset: _roomAsset,
    roomPublicUrl: _roomPublicUrl,
    roomUrl: _roomUrl,
    ...persistedExperienceConfig
  } = experienceConfig;
  return {
    ...withoutRoomSkin,
    experienceConfig: {
      ...persistedExperienceConfig,
      productTransform: normalizeProductExperienceTransform(persistedExperienceConfig.productTransform),
      cameraSafety: normalizeExperienceCameraSafety(persistedExperienceConfig.cameraSafety),
    },
  };
}

function normalizeProductExperienceTransform(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const vector = (key, fallback) => Array.isArray(source[key]) && source[key].length === 3 && source[key].every(Number.isFinite)
    ? [...source[key]]
    : fallback;
  return {
    groundingMode: source.groundingMode === "auto" ? "auto" : "manual",
    position: vector("position", [0, 0, 0]),
    rotation: vector("rotation", [0, 0, 0]),
    scale: vector("scale", [1, 1, 1]),
  };
}

function normalizeExperienceCameraSafety(value) {
  const rotationMode = ["auto", "free", "custom"].includes(value?.rotationMode) ? value.rotationMode : "auto";
  const custom = value?.custom ?? {};
  const number = (key, min, max, fallback) => Number.isFinite(custom[key]) && custom[key] >= min && custom[key] <= max ? custom[key] : fallback;
  return {
    rotationMode,
    custom: {
      leftDegrees: number("leftDegrees", 0, 180, 180),
      rightDegrees: number("rightDegrees", 0, 180, 180),
      minPolarDegrees: number("minPolarDegrees", 0, 87, 0),
      maxPolarDegrees: number("maxPolarDegrees", 1, 88, 88),
    },
  };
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
  const normalized = normalizeShowroomConfigSnapshot(stripShowroomRuntimeFields(snapshot));
  if (writeSchemaVersion === SHOWROOM_CONFIG_SCHEMA_VERSION) return normalized;
  // A rollback pin stops introducing newer rows; it must never down-migrate a
  // snapshot that was already persisted by a newer writer and then edited.
  if (
    writeSchemaVersion < SHOWROOM_CONFIG_SCHEMA_VERSION
    && Number.isInteger(storedSchemaVersion)
    && storedSchemaVersion > writeSchemaVersion
  ) {
    return normalized;
  }
  if (writeSchemaVersion === 2) return projectShowroomSnapshotToV2(normalized);
  if (writeSchemaVersion === 3) return projectShowroomSnapshotToV3(normalized);
  if (writeSchemaVersion === 4) return projectShowroomSnapshotToV4(normalized);
  throw new Error(`Unsupported Showroom config write schema version: ${writeSchemaVersion}`);
}

// Resolved asset URLs belong to the editor/viewer response, never to a draft
// snapshot. Asset ids (and safe legacy keys where supported) remain the stable
// persistence contract; dropping these fields also lets a later read resolve a
// fresh signed/public URL instead of preserving an obsolete one.
function stripShowroomRuntimeFields(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  const { thumbnailUrl: _thumbnailUrl, ...source } = snapshot;
  const environmentConfig = source.environmentConfig && typeof source.environmentConfig === "object"
    ? Object.fromEntries(Object.entries(source.environmentConfig).filter(([key]) => key !== "hdrPublicUrl"))
    : source.environmentConfig;
  const placements = Array.isArray(source.placements)
    ? source.placements.map((placement) => {
      if (!placement || typeof placement !== "object") return placement;
      const { asset: _asset, modelUrl: _modelUrl, ...persistedPlacement } = placement;
      return persistedPlacement;
    })
    : source.placements;
  return {
    ...source,
    ...(environmentConfig === undefined ? {} : { environmentConfig }),
    ...(placements === undefined ? {} : { placements }),
  };
}
