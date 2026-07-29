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
export const SHOWROOM_CONFIG_SCHEMA_VERSION = 2;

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

export function normalizeProductConfigSnapshot(snapshot) {
  return normalize(snapshot, PRODUCT_UPGRADES, PRODUCT_CONFIG_SCHEMA_VERSION);
}

export function normalizeShowroomConfigSnapshot(snapshot) {
  return normalize(snapshot, SHOWROOM_UPGRADES, SHOWROOM_CONFIG_SCHEMA_VERSION);
}
